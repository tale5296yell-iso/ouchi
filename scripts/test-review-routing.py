"""Actions 本体の振り分けを架空の PR で実行する。要 PyYAML、Bash、jq。"""

import base64
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

import yaml


WORKFLOWS = Path(__file__).resolve().parents[1] / ".github/workflows"
HEAD, BASE = "a" * 40, "b" * 40
FAKE_GH = """
import os, sys
pr = "repos/owner/demo/pulls/4"
patterns = "repos/owner/demo/contents/.github/ai-review-paths.txt?ref=" + os.environ["BASE_SHA"]
args = sys.argv[1:]
if args == ["api", pr]:
    print(os.environ["PULL"])
elif args == ["api", pr+"/files?per_page=100", "--paginate", "--slurp"]:
    print(os.environ["FILES"])
elif args == ["api", patterns]:
    print(os.environ["PATTERNS"])
else:
    sys.exit("読み取りの対象外です "+str(args))
"""


class ReviewRouting(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.source = (WORKFLOWS / "ai-review.yml").read_text()
        cls.workflow = yaml.safe_load(cls.source)
        cls.script = cls.workflow["jobs"]["gate"]["steps"][0]["run"]

    def verify(self, expected, path="src/home.ts", *, branch="codex/demo", changes=30,
               labels=(), previous=None, count=1):
        with tempfile.TemporaryDirectory() as root:
            work = Path(root)
            gh = work / "gh"
            gh.write_text(f"#!{sys.executable} -I\n" + FAKE_GH)
            gh.chmod(0o700)
            patterns = dict(type="file", encoding="base64", content=base64.encodebytes(
                b"# rules\r\nsrc/save/*\r\ndocs/story*.md\r\nAGENTS.md").decode())
            files = [{"filename": path}] + [{"filename": f"src/{i}.ts"} for i in range(1, count)]
            if previous:
                files[0].update(previous_filename=previous, status="renamed")
            pull = dict(state="open", draft=False, changed_files=len(files), additions=changes, deletions=0,
                        base=dict(sha=BASE), head=dict(ref=branch, sha=HEAD), labels=[dict(name=l) for l in labels])
            summary = work/"summary"
            env = dict(PATH=root+os.pathsep+os.defpath, REPO="owner/demo", PR="4",
                       BASE_SHA=BASE, HEAD_SHA=HEAD, PATTERNS=json.dumps(patterns),
                       PULL=json.dumps(pull), FILES=json.dumps([files]),
                       GITHUB_STEP_SUMMARY=str(summary))
            run = subprocess.run(["bash", "-c", self.script], cwd=work, env=env,
                                 capture_output=True, text=True, timeout=15)
            self.assertEqual(run.returncode, 0, run.stderr)
            result = summary.read_text()
            self.assertIn(expected, result.splitlines()[0])
            self.assertIn(HEAD, result)
            self.assertIn(BASE, result)
            if expected in ("標準", "重要"):
                side = "Codex" if branch.startswith("codex/") else "Claude"
                self.assertIn(side + " 内の新しい独立担当", result)
                self.assertEqual("本人の確認" in result, expected == "重要")

    def test_行数を問わず実装した側で独立確認(self):
        for branch in ("codex/edit", "claude/edit"):
            with self.subTest(branch=branch):
                self.verify("標準", branch=branch, count=8, changes=900)
                self.verify("標準", branch=branch, changes=1)
                self.verify("標準", "docs/example.js", branch=branch, changes=1)

    def test_重要変更は文書や小変更でも本人確認が必要(self):
        for branch in ("codex/edit", "claude/edit"):
            with self.subTest(branch=branch):
                for path in ("src/save/db.ts", "docs/story.md", "AGENTS.md", ".github/workflows/check.yml"):
                    self.verify("重要", path, branch=branch, changes=1)
                self.verify("重要", "docs/guide.md", branch=branch, labels=["review:full"])
                self.verify("重要", "docs/guide.md", branch=branch, previous="src/save/db.ts")
                self.verify("重要", "docs/guide.md", branch=branch, previous=".github/workflows/check.yml")

    def test_通常文書だけを省略し担当不明や停止中は保留(self):
        self.verify("省略", "docs/guide.md", changes=999)
        self.verify("標準", "docs/guide.md", previous="src/index.ts")
        for path in ("docs/guide.md", "src/save/db.ts", "src/index.ts"):
            self.verify("保留", path, branch="feature/claude/demo")
        for label in ("review:skip", "人の確認待ち"):
            self.verify("保留", labels=[label, "review:full"])

    def test_旧ラベルを確認済みと見なさない(self):
        self.verify("標準", labels=["ai-review:claude"])
        self.verify("標準", labels=["AIの直し-v2-1", "ai-review:codex"])
        self.verify("重要", labels=["ai-review:full"])

    def test_読み取り専用の判定だけを実行する(self):
        self.assertEqual(self.workflow["permissions"], {"contents": "read", "pull-requests": "read"})
        self.assertEqual(set(self.workflow["jobs"]), {"gate"})
        gate = self.workflow["jobs"]["gate"]
        self.assertNotIn("permissions", gate)
        self.assertEqual(len(gate["steps"]), 1)
        self.assertEqual(gate["steps"][0]["env"]["GH_TOKEN"], "${{ github.token }}")
        self.assertNotRegex(self.source, r"secrets\.|@codex|@claude|uses:|AI_PUSH_TOKEN|issues/")
        for file in ("ai-fix.yml", "deep-review-fix.yml"):
            self.assertFalse((WORKFLOWS / file).exists())


if __name__ == "__main__":
    unittest.main()
