"""Actions 本体の振り分けを架空の PR で実行する。要 PyYAML、Bash、jq。"""

import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

import yaml


WORKFLOWS = Path(__file__).resolve().parents[1] / ".github/workflows"
HEAD, BEFORE = "a" * 40, "b" * 40
FAKE_GH = """
import json, os, sys
pr = "repos/owner/demo/pulls/4"
issue = pr.replace("pulls", "issues")
args = sys.argv[1:]
if args == ["api", pr]:
    print(os.environ["PULL"])
elif args == ["api", pr+"/files?per_page=100", "--paginate", "--slurp"]:
    print(os.environ["FILES"])
elif args[:4] == ["api", issue+"/comments?per_page=100", "--paginate", "--jq"]:
    print("<!-- ai-fix:v2 1 "+os.environ["BEFORE"]+" "+os.environ["HEAD_SHA"]+" -->")
elif args[:3] == ["api", issue+"/comments", "-f"]:
    with open("comment", "w") as f:
        f.write(args[3])
    print(json.dumps({"id": 123, "created_at": "2026-01-01T12:00:00Z"}))
elif args == ["api", issue+"/labels", "-f", "labels[]=ai-review:full"]:
    with open("posted", "a") as f:
        f.write("full")
    print(json.dumps([{"name":"ai-review:full"}]))
else:
    sys.exit("未定義の呼び出し "+str(args))
"""


class ReviewRouting(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.jobs = yaml.safe_load((WORKFLOWS / "ai-review.yml").read_text())["jobs"]
        cls.script = next(s["run"] for s in cls.jobs["gate"]["steps"] if s.get("id") == "decide")

    def verify(self, expected, path="src/home.ts", *, branch="codex/demo", changes=30,
               labels=(), previous=None, count=1):
        with tempfile.TemporaryDirectory() as root:
            work = Path(root)
            gh = work / "gh"
            gh.write_text(f"#!{sys.executable} -I\n" + FAKE_GH)
            gh.chmod(0o700)
            (work / ".github").mkdir()
            (work / ".github/ai-review-paths.txt").write_text("src/save/*\n.github/*\n")
            files = [{"filename": path}] + [{"filename": f"src/{i}.ts"} for i in range(1, count)]
            if previous:
                files[0].update(previous_filename=previous, status="renamed")
            pull = dict(state="open", draft=False, changed_files=len(files), additions=changes, deletions=0,
                        head=dict(ref=branch, sha=HEAD), labels=[dict(name=l) for l in labels])
            out, summary = work/"out", work/"summary"
            out.touch()
            env = dict(PATH=root+os.pathsep+os.defpath, REPO="owner/demo", PR="4",
                       BEFORE=BEFORE, HEAD_SHA=HEAD, SMALL="30", ACTION="synchronize",
                       PULL=json.dumps(pull), FILES=json.dumps([files]),
                       GITHUB_OUTPUT=str(out), GITHUB_STEP_SUMMARY=str(summary))
            run = subprocess.run(["bash", "-c", self.script], cwd=work, env=env,
                                 capture_output=True, text=True, timeout=15)
            self.assertEqual(run.returncode, 0, run.stderr)
            result = dict(line.split("=", 1) for line in out.read_text().splitlines())
            self.assertEqual(result.get("mode"), expected)
            self.assertEqual((work/"posted").exists(), expected in ("full", "codex"))
            self.assertEqual(summary.exists(), expected == "subagent")
            self.assertNotIn("split", result)

    def test_標準は作者やファイル数を問わず外部へ依頼しない(self):
        for branch in ("codex/edit", "claude/edit", "feature"):
            self.verify("subagent", branch=branch, count=8)
        self.verify("subagent", changes=900)
        self.verify("subagent", labels=["ai-review:claude"])
        self.verify("subagent", labels=["AIの直し-v2-1", "ai-review:codex"])

    def test_軽量と保留は従来どおり(self):
        self.verify("skip", changes=29)
        self.verify("skip", path="docs/guide.md", changes=999)
        for label in ("review:skip", "人の確認待ち"):
            self.verify(None, labels=[label])

    def test_重要箇所と明示ラベル及び重要な自動修正直後はGitHubのCodexに依頼(self):
        self.verify("full", "src/save/db.ts", changes=1)
        self.verify("full", "src/save/db.ts", changes=900, count=9)
        self.verify("full", previous="src/save/old.ts")
        self.verify("full", ".github/scripts/merge-check.mjs")
        self.verify("full", "docs/guide.md", labels=["review:full"])
        self.verify("full", labels=["ai-review:full", "AIの直し-v2-1"])
        self.verify("skip", labels=["ai-review:full"])
        self.verify("codex", ".github/workflows/check.yml")
        self.verify("codex", ".github/workflows/check.yml", labels=["review:full"])
        self.verify("codex", "src/save/db.ts", previous=".github/workflows/check.yml")

    def test_標準から外部確認や自動修正が始まらない(self):
        self.assertEqual(self.jobs["codex"]["if"],
                         "needs.gate.outputs.mode == 'codex' || needs.gate.outputs.mode == 'full'")
        self.assertEqual(set(self.jobs), {"gate", "codex"})
        self.assertNotIn("claude", json.dumps(self.jobs).lower())
        for file in ("ai-fix.yml", "deep-review-fix.yml"):
            self.assertFalse((WORKFLOWS / file).exists())

    def test_依頼時に対象を再照合し今回の投稿の記録だけを渡す(self):
        request = next(s["run"] for s in self.jobs["codex"]["steps"] if s.get("id") == "request")
        for sha, labels, pat in [(HEAD, [], True), (BEFORE, [], True), (HEAD, [], False),
                                 (HEAD, ["人の確認待ち"], True), (HEAD, ["review:skip"], True)]:
            with self.subTest(sha=sha, labels=labels, pat=pat), tempfile.TemporaryDirectory() as root:
                work = Path(root)
                gh = work / "gh"
                gh.write_text(f"#!{sys.executable} -I\n" + FAKE_GH)
                gh.chmod(0o700)
                out = work / "out"
                out.touch()
                pull = dict(state="open", draft=False, head=dict(sha=sha),
                            labels=[dict(name=l) for l in labels])
                env = dict(PATH=root+os.pathsep+os.defpath, REPO="owner/demo", PR="4",
                           HEAD_SHA=HEAD, FOLLOW="yes", WORKFLOW="no", MODE="full",
                           HAS_PAT=str(pat).lower(), PULL=json.dumps(pull), GITHUB_OUTPUT=str(out))
                run = subprocess.run(["bash", "-c", request], cwd=work, env=env,
                                     capture_output=True, text=True, timeout=15)
                self.assertEqual(run.returncode, 0, run.stderr)
                comment = work / "comment"
                current = sha == HEAD and not labels
                self.assertEqual(comment.exists(), current)
                if current and pat:
                    self.assertIn("@codex review", comment.read_text())
                    self.assertIn(HEAD, comment.read_text())
                    self.assertIn("PR 全体", comment.read_text())
                    self.assertEqual(out.read_text().splitlines(), [
                        "request_id=123", "requested_at=2026-01-01T12:00:00Z", "requested=yes"])
                else:
                    self.assertEqual(out.read_text(), "")


if __name__ == "__main__":
    unittest.main()
