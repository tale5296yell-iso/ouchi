"""追加画像を分担したときの確認記録を架空の差分で検査する。"""

from io import StringIO
import json
from pathlib import Path
import sys
import unittest

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / ".github/scripts"))
from scope_review import Review


VALUES = dict(focus="情報保護", basis="仕様と一致", verdict="問題なし")
FIELDS = {key: {"enum": [value]} for key, value in VALUES.items()}
SCHEMA = {"properties": {"checks": {"items": {"properties": FIELDS}}}}


class Stopped(Exception):
    pass


def stop(message):
    raise Stopped(message)


class ImageProof(unittest.TestCase):
    def setUp(self):
        self.files = {f"src/guide/{i}.webp": dict(status="added", changes=0) for i in range(64)}
        self.files.update({f"src/View{i}.tsx": {"patch": "変更"} for i in range(11)})
        self.files.update({f"src/View{i}.test.tsx": {"patch": "変更"} for i in range(7)})
        self.env = dict(REPO="demo/example", PR="27", GITHUB_RUN_ID="15", GITHUB_RUN_ATTEMPT="1",
                        BASE_SHA="b" * 40, HEAD_SHA="a" * 40)
        for key in ("storage", "api", "ui", "regression"):
            self.save(key)

    def review(self, job="claude-first"):
        return Review(dict(self.env, GITHUB_JOB=job), self.files, SCHEMA, stop)

    def save(self, key, complete=True):
        review = self.review("scope-" + key)
        checks = [dict(file=path, line=int("patch" in self.files[path]), **VALUES)
                  for path in sorted(review.paths)] if complete else None
        out = StringIO()
        review.emit(out, checks, [])
        result = dict(line.split("=", 1) for line in out.getvalue().splitlines())
        self.env["PROOF_" + key.upper()] = result["proof"]
        self.env["HAS_" + key.upper()] = "true" if "result" in result else "false"

    def test_全体確認でコードの根拠を画像で代替できない(self):
        overall = self.review()
        task, _ = overall.request()
        self.assertIn("コードと追加画像は別々", task)
        evidence = set()
        for key in ("storage", "api", "ui", "regression"):
            reviewer = self.review("scope-" + key)
            prompt, tools = reviewer.request()
            self.assertIn("画像ごとにline=0", prompt)
            if all(name.endswith(".webp") for name in reviewer.paths):
                self.assertEqual(tools.count("Bash("), 2)
            for name in reviewer.paths:
                self.assertEqual(tools.count(" " + name + ")") + tools.count(" " + name + " "), 1)
            for suffix in (".webp", ".tsx"):
                paths = sorted(p for p in reviewer.paths if p.endswith(suffix))
                if paths:
                    evidence.add(paths[0])
        self.assertEqual(len(evidence), 6)
        self.assertTrue(overall.covered(evidence))
        for path in evidence:
            self.assertFalse(overall.covered(evidence - {path}))

    def test_画像を一枚欠くか別担当と交換すると全体確認に進めない(self):
        storage = json.loads(self.env["PROOF_STORAGE"])
        api = json.loads(self.env["PROOF_API"])
        self.assertTrue(storage[2] and api[2], "両担当に確認対象の画像が必要")
        image = storage[2].pop()
        self.env["PROOF_STORAGE"] = json.dumps(storage)
        with self.assertRaises(Stopped):
            self.review()
        storage[2].append(api[2].pop())
        api[2].append(image)
        self.env.update(PROOF_STORAGE=json.dumps(storage), PROOF_API=json.dumps(api))
        with self.assertRaises(Stopped):
            self.review()

    def test_再確認は未完の担当全件を必要とし全体確認は各担当の根拠を必要とする(self):
        assigned = self.review("scope-storage").paths
        self.assertTrue(assigned)
        self.save("storage", complete=False)
        with self.assertRaises(Stopped):
            self.review()
        retry = self.review("scope-retry")
        self.assertEqual(retry.paths, assigned)
        self.assertFalse(retry.covered(assigned - {min(assigned)}))
        self.save("retry")
        overall = self.review()
        self.assertCountEqual((row[0] for row in overall.prior), self.files.keys())
        self.assertTrue(overall.covered(set(self.files)))
        self.assertFalse(overall.covered(set(self.files) - assigned))
        proof = json.loads(self.env["PROOF_RETRY"])
        proof[2].pop()
        self.env["PROOF_RETRY"] = json.dumps(proof)
        with self.assertRaises(Stopped):
            self.review()


if __name__ == "__main__":
    unittest.main()
