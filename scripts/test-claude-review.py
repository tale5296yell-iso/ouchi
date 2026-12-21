"""python3 scripts/test-claude-review.py（PyYAML 6）。実際の判定手順だけを架空の応答で検査する。"""

import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

import yaml


WORKFLOW = Path(__file__).resolve().parents[1] / ".github/workflows/ai-review.yml"
HEAD, BASE = "a" * 40, "b" * 40
PRIVATE = "架空の予定と家族の名前"
FILE = "src/test.ts"

# 実際の gh・認証情報・ネットワークを使わず、指定した読み取りだけに答える。
FAKE_GH = """
import os, sys
path = "repos/owner/repo/pulls/125"
args = sys.argv[1:]
if args == ["api", path]:
    print(os.environ["PULL"])
elif args == ["api", path + "/files?per_page=100", "--paginate", "--slurp"]:
    print(os.environ.get('FILES','[[{"filename":"src/test.ts","status":"modified"}]]'))
elif any(args == ["api", path + "/" + part + "?per_page=100", "--paginate", "--slurp"]
         for part in ("reviews", "comments")):
    print(os.environ.get("COMMENTS", "[[]]"))
elif args == ["api", path.replace("/pulls/", "/issues/") + "/comments?per_page=100", "--paginate", "--slurp"]:
    print(os.environ.get("NOTES", "[[]]"))
else:
    sys.exit("未定義の呼び出し " + str(args))
"""


class ClaudeReview(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.jobs = yaml.safe_load(WORKFLOW.read_text())["jobs"]
        cls.steps = {s.get("id"): s for s in cls.jobs["claude-first"]["steps"]}

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        gh = self.root / "gh"
        gh.write_text(f"#!{sys.executable} -I\n" + FAKE_GH)
        gh.chmod(0o700)
        self.pull = dict(state="open", draft=False, changed_files=1,
                         head={"sha": HEAD}, base={"sha": BASE},
                         labels=[{"name": "ai-review:claude"}])

    def step(self, name, retry=False, *, allow_failure=False, **inputs):
        step = self.steps[name]
        self.assertEqual(step["shell"], "python3 -I {0}")
        script, out, summary = (self.root / f for f in ("run.py", "out", "summary"))
        script.write_text(step["run"])
        out.write_text("")
        summary.write_text("")
        env = dict(PATH=str(self.root), GH_TOKEN="dummy", REPO="owner/repo", PR="125",
                   HEAD_SHA=HEAD, BASE_SHA=BASE, MODE=inputs.pop("MODE", "claude"), PULL=json.dumps(self.pull),
                   GITHUB_JOB=inputs.pop("JOB", "claude-retry" if retry else "claude-first"),
                   GITHUB_STEP_SUMMARY=str(summary), GITHUB_OUTPUT=str(out), **inputs)
        if name == "receipt":
            response = self.root / "claude-execution-output.json"
            response.write_text(json.dumps(inputs.get("messages", [])))
            env.update(RUNNER_TEMP=str(self.root), EXECUTION_FILE=str(response), HAS_RESULT="true")
            env.pop("messages", None)
        run = subprocess.run([sys.executable, "-I", script], cwd=self.root, env=env,
                             text=True, capture_output=True, timeout=10)
        self.log = run.stdout
        self.assertNotIn(PRIVATE, summary.read_text() + run.stdout + run.stderr)
        if not allow_failure:
            self.assertEqual(run.returncode, 0, run.stderr)
        result = dict(line.split("=", 1) for line in out.read_text().splitlines() if "=" in line)
        if name == "receipt" and run.returncode == 0:
            self.assertIn("status", result)
        return result

    def example(self):
        out = self.step("current")
        self.assertEqual(out.get("go"), "yes")
        self.schema = out["schema"]
        fields = json.loads(self.schema)["properties"]["checks"]["items"]["properties"]
        check = dict(file=FILE, line=1, focus=fields["focus"]["enum"][0],
                     basis=fields["basis"]["enum"][0], verdict="問題なし")
        return dict(head=HEAD, complete=True, required=[], reason="完了", checks=[check])

    def receipt(self, data, status, retry=False, extra=None):
        messages = [dict(type="result", subtype="success", is_error=False,
                         structured_output=data, **(extra or {}))]
        out = self.step("receipt", retry, messages=messages, SCHEMA=self.schema)
        self.assertEqual(out.get("status", "stop"), status)
        if status not in ("clean", "findings"):
            self.assertNotIn("result", out)
        if status in ("clean", "findings"):
            self.assertEqual(json.loads(out["result"]),
                             {key: data[key] for key in ("head", "complete", "required")})

    def test_分担の照合から不足分野だけの再確認と全体判定まで(self):
        import shutil
        rules = self.root / "review-rules"
        rules.mkdir()
        for script in ("scope_review.py", "scope_plan.py"):
            shutil.copyfile(WORKFLOW.parents[1] / "scripts" / script, rules / script)
        groups = {"storage":["db/save.sql"], "api":["server/a.ts", "server/b.ts"],
                  "ui":["src/Page.tsx"], "regression":["src/Page.test.tsx"]}
        files = [dict(filename=name, status="modified", patch="") for paths in groups.values()
                 for name in paths]
        self.pull["changed_files"] = len(files)
        env = dict(SPLIT="yes", RUNNER_TEMP=str(self.root), GITHUB_RUN_ID="17", GITHUB_RUN_ATTEMPT="1",
                   FILES=json.dumps([files]))
        clean = self.example()

        def stage(job, paths, complete=True, **extra):
            self.assertEqual(self.jobs[job]["steps"], self.jobs["claude-first"]["steps"])
            opts = dict(env, JOB=job, **extra)
            ready = self.step("current", **opts)
            self.assertEqual(ready.get("go"), "yes", self.log)
            if job == "scope-retry":
                self.assertIn("server/a.ts", ready["prompt"])
                self.assertNotIn("src/Page.tsx", ready["prompt"])
            checks = [dict(clean["checks"][0], file=name) for name in paths]
            data = dict(clean, checks=checks, complete=complete, reason="完了" if complete else "関連コード未確認")
            msgs = [dict(type="result", subtype="success", is_error=False, structured_output=data)]
            result = self.step("receipt", SCHEMA=ready["schema"], messages=msgs, **opts)
            if job.startswith("scope-") and "proof" in result:
                key = job[6:].upper()
                env["PROOF_" + key] = result["proof"]
                env["HAS_" + key] = "true" if "result" in result else "false"
            return result

        for key, paths in groups.items():
            done = stage("scope-" + key, paths, key != "api")
            self.assertEqual(done["status"], "retry" if key == "api" else "clean")
        self.assertNotIn("go", self.step("current", JOB="claude-first", **env))
        self.assertNotIn("go", self.step("current", JOB="scope-retry",
                          COMMENTS=json.dumps([[dict(commit_id=HEAD)]]), **env))
        done = stage("scope-retry", groups["api"])
        self.assertEqual(json.loads(done["result"])["covers"], ["api"])
        self.assertEqual(stage("claude-first", groups["api"])["status"], "stop")
        paths = [paths[0] for paths in groups.values()]
        self.assertEqual(stage("claude-first", paths, False)["status"], "stop")
        final = stage("claude-first", paths)
        self.assertEqual(final["status"], "clean")
        self.assertIn("5 / 5", (self.root / "summary").read_text())
        self.assertNotIn("go", self.step("current", JOB="claude-first",
                         **dict(env, GITHUB_RUN_ID="18")))

    def test_統合判定の証跡を維持(self):
        jobs = [j for j in self.jobs.values() if j.get("name") == "Claude のレビュー"]
        self.assertEqual(len(jobs), 1)
        names = [s.get("name") for s in jobs[0]["steps"]]
        for label in ("必須なし", "必須あり"):
            self.assertEqual(names.count(f"Claude の完了を確認（{label}）"), 1)

    def test_完了した版の必須指摘だけを自動修正に渡す(self):
        data = self.example()
        self.receipt(data, "clean")
        data["checks"][0]["verdict"] = "注意"
        self.receipt(data, "clean")
        data["checks"][0]["verdict"] = "必須"
        data["required"] = [f"{FILE}:1 {PRIVATE}"]
        self.receipt(data, "findings")

    def test_同じ版での確認不足だけ一度再試行(self):
        data = self.example()
        self.assertEqual(self.step("current", retry=True).get("go"), "yes")
        self.receipt(data, "clean", retry=True)
        for reason in ("差分未確認", "関連コード未確認"):
            incomplete = dict(data, complete=False, reason=reason, checks=[])
            self.receipt(incomplete, "retry")
            self.receipt(incomplete, "stop", retry=True)
            self.receipt(dict(incomplete, head=BASE), "stop")
            self.receipt(dict(incomplete, required=[PRIVATE]), "stop")

    def test_不明な結果や不正な根拠は採用しない(self):
        data = self.example()
        check = data["checks"][0]
        for bad in ("", PRIVATE, "{}", dict(data, head=BASE), dict(data, checks=[]),
                    dict(data, complete=False, reason=PRIVATE),
                    dict(data, checks=[dict(check, file="src/other.ts")]),
                    dict(data, checks=[dict(check, focus=PRIVATE)])):
            with self.subTest(case=bad):
                self.receipt(bad, "stop")

    def test_再確認時に投稿済みの指摘を見落とさない(self):
        comments = json.dumps([[{"commit_id": HEAD}]])
        notes = json.dumps([[{"user":{"login":"claude[bot]"}}]])
        self.assertNotIn("go", self.step("current", retry=True, COMMENTS=comments))
        self.pull["labels"] = [{"name":"ai-review:full"}]
        self.assertNotIn("go", self.step("current", retry=True, MODE="full", COMMENTS=comments))
        self.assertIn("現版", self.log)
        self.assertEqual("yes", self.step("current", retry=True, MODE="full", NOTES=notes)["go"])
        self.assertEqual("yes", self.step("current", retry=True, MODE="full")["go"])

    def test_重要な変更で事前相談があっても差分全体を独立に確認(self):
        self.pull["labels"] = [{"name":"ai-review:full"}]
        notes = json.dumps([[{"user":{"login":"claude[bot]"}}] * 3])
        command = f"git diff --no-ext-diff --no-textconv {BASE}...{HEAD}"
        for retry in (False, True):
            out = self.step("current", retry=retry, MODE="full", NOTES=notes)
            self.assertEqual(out["tools"], f"Read,Glob,Grep,Bash({command}),")
            self.assertTrue(out["prompt"].startswith(command))
            for expected in ("全ファイル", "権限の境界", "失敗例", "再検証"):
                self.assertIn(expected, out["prompt"])
            self.assertNotIn("plugins", self.steps["review"]["with"])
        self.assertEqual(0, self.jobs["claude-first"]["steps"][0]["with"]["fetch-depth"])

    def test_停止理由を公開しても回答本文は載せない(self):
        data = self.example()
        for patch, reason in [
            ({"checks":[]}, "0 / 1"),
            ({"required":[PRIVATE]}, "必須の指摘"),
            ({"reason":PRIVATE}, "形式"),
            ({"reason":"その他"}, "理由"),
        ]:
            self.receipt(dict(data, **patch), "stop")
            self.assertIn("::warning::", self.log)
            self.assertIn(reason, self.log)
        self.receipt(dict(data, complete=False, reason="差分未確認"), "retry")
        self.assertIn("::notice::", self.log)

    def test_制限や失敗の再試行を禁止(self):
        data = dict(self.example(), complete=False, reason="差分未確認", checks=[])
        for reason in ("認証・権限", "利用制限", "その他"):
            self.receipt(dict(data, reason=reason), "stop")
        self.receipt(data, "stop", extra={"permission_denials": ["Read"]})
        success = dict(type="result", subtype="success", is_error=False, structured_output=data)
        for messages in ([], [dict(success, is_error=True)],
                         [dict(type="assistant", error="billing_error"), success],
                         [dict(type="rate_limit_event", rate_limit_info=dict(status="rejected")), success]):
            self.assertEqual("stop", self.step("receipt", messages=messages, SCHEMA=self.schema)["status"])

    def test_採用するのは成功した一回だけ(self):
        collect = self.jobs["claude"]["steps"][0]["run"]
        self.assertEqual(self.jobs["claude-first"]["steps"], self.jobs["claude-retry"]["steps"])
        for first, status, retry, final, has_first, has_retry, expected in [
            ("success","clean","skipped","",True,False,"clean"),
            ("success","findings","skipped","",True,False,"findings"),
            ("success","retry","success","clean",False,True,"clean"),
            ("success","retry","success","findings",False,True,"findings"),
            ("success","retry","success","stop",False,False,None),
            ("success","retry","failure","clean",False,True,None),
            ("success","stop","skipped","",False,False,None),
            ("failure","clean","skipped","",True,False,None),
            ("success","clean","skipped","",False,False,None),
            ("success","findings","success","clean",True,True,None),
        ]:
            out = self.root / "final"
            out.write_text("")
            env = dict(FIRST=first, STATUS=status, RETRY=retry, FINAL_STATUS=final,
                       HAS_FIRST=str(has_first).lower(), HAS_RETRY=str(has_retry).lower(),
                       GITHUB_OUTPUT=str(out))
            run = subprocess.run(["bash", "-c", collect], env=env, capture_output=True)
            self.assertEqual(run.returncode == 0, bool(expected))
            self.assertEqual(out.read_text().strip(), f"status={expected}" if expected else "")

    def test_確認記録と変更一覧の一致(self):
        data = self.example()
        self.receipt(data, "clean")
        report = (self.root / "summary").read_text()
        for expected in (BASE, HEAD, FILE, "確認完了", "1 / 1", data["checks"][0]["basis"]):
            self.assertIn(expected, report)
        self.pull["changed_files"] = 2
        self.receipt(data, "stop")

    def test_版変更や保留のとき再依頼しない(self):
        original = self.pull
        for change in (dict(head={"sha": BASE}), dict(base={"sha": HEAD}), dict(draft=True),
                       dict(state="closed"), dict(labels=[{"name": "人の確認待ち"}]),
                       dict(labels=[{"name": "review:skip"}])):
            with self.subTest(change=change):
                self.pull = {**original, **change}
                self.assertNotEqual(self.step("current", retry=True, allow_failure=True).get("go"), "yes")


if __name__ == "__main__":
    unittest.main()
