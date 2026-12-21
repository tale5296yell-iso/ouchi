"""分野別の記録を架空データだけで照合する。python3 scripts/test-scope-review.py で実行。"""

from io import StringIO
import json
from pathlib import Path
import sys
import unittest

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / ".github/scripts"))
from scope_review import Review


STAMP = dict(REPO="demo/example", PR="27", GITHUB_RUN_ID="15", GITHUB_RUN_ATTEMPT="1",
             BASE_SHA="b" * 40, HEAD_SHA="a" * 40)
GROUPS = {
    "storage": ["db/table.sql"],
    "api": ["server/events.ts", "server/list.ts"],
    "ui": ["src/Week.tsx", "src/Item.tsx"],
    "regression": ["server/events.test.ts"],
}
FIELDS = {
    "focus": {"enum": ["既存機能"]},
    "basis": {"enum": ["仕様と一致"]},
    "verdict": {"enum": ["問題なし", "注意", "必須"]},
}
SCHEMA = {"properties": {"checks": {"items": {"properties": FIELDS}}}}
PRIVATE = "必須の指摘の本文"


class Stopped(Exception):
    pass


def stop(message):
    raise Stopped(message)


def emit(review, verdict="問題なし"):
    checks = [dict(file=path, line=1, focus="既存機能", basis="仕様と一致", verdict=verdict)
              for path in sorted(review.paths)] if verdict else None
    out = StringIO()
    review.emit(out, checks, [PRIVATE] if verdict == "必須" else [])
    return dict(line.split("=", 1) for line in out.getvalue().splitlines())


class ScopeReview(unittest.TestCase):
    def setUp(self):
        self.files = {path: {"patch": "変更"} for paths in GROUPS.values() for path in paths}

    def review(self, job, env):
        return Review(dict(env, GITHUB_JOB=job), self.files, SCHEMA, stop)

    def save(self, env, key, verdict):
        out = emit(self.review("scope-" + key, env), verdict)
        env["PROOF_" + key.upper()] = out["proof"]
        env["HAS_" + key.upper()] = "true" if "result" in out else "false"
        return out

    def first(self, **verdicts):
        env = STAMP.copy()
        for key in GROUPS:
            self.save(env, key, verdicts.get(key, "問題なし"))
        return env

    def test_担当は全件を確認し全体は各分野の根拠を確認する(self):
        api = self.review("scope-api", STAMP)
        self.assertTrue(api.covered(set(GROUPS["api"])))
        self.assertFalse(api.covered({"server/events.ts"}))
        self.assertFalse(api.covered(set(self.files)))
        overall = self.review("claude-first", self.first())
        evidence = {paths[0] for paths in GROUPS.values()}
        self.assertTrue(overall.covered(evidence))
        for path in evidence:
            self.assertFalse(overall.covered(evidence - {path}))

    def test_空分野は明示した完了記録が必要だが全体確認の根拠は不要(self):
        del self.files["db/table.sql"]
        env = self.first()
        self.assertTrue(self.review("claude-first", env).covered(set(self.files)))
        for patch in (dict(PROOF_STORAGE=""), dict(HAS_STORAGE="false")):
            with self.assertRaises(Stopped):
                self.review("claude-first", dict(env, **patch))
        with self.assertRaises(Stopped):
            self.review("scope-retry", self.first(storage=None))

    def test_一つまたは複数の未完了分野だけを再確認する(self):
        for missing in (["api"], ["storage", "ui"], list(GROUPS)):
            with self.subTest(missing=missing):
                env = self.first(**dict.fromkeys(missing))
                with self.assertRaises(Stopped):
                    self.review("claude-first", env)
                retry = self.review("scope-retry", env)
                expected = {path for key in missing for path in GROUPS[key]}
                self.assertEqual(retry.paths, expected)
                task, tools = retry.request()
                for path in self.files:
                    self.assertEqual(path in task, path in expected)
                    self.assertEqual(path in tools, path in expected)
                out = self.save(env, "retry", "問題なし")
                self.assertEqual(json.loads(out["result"])["covers"], missing)
                overall = self.review("claude-first", env)
                self.assertCountEqual((row[0] for row in overall.prior), self.files.keys())
                self.assertEqual(emit(overall)["status"], "clean")

    def test_再確認の欠落や重複を止める(self):
        env = self.first(api=None)
        self.save(env, "retry", "問題なし")
        with self.assertRaises(Stopped):
            self.review("claude-first", dict(env, HAS_RETRY="false"))
        with self.assertRaises(Stopped):
            self.review("claude-first", dict(env, HAS_API="true"))
        self.save(env, "api", "問題なし")
        for job in ("scope-retry", "claude-first"):
            with self.assertRaises(Stopped):
                self.review(job, env)

    def test_別の分野に注意か必須があれば再確認を止める(self):
        for verdict in ("注意", "必須"):
            with self.assertRaises(Stopped):
                self.review("scope-retry", self.first(api=None, ui=verdict))

    def test_初回と再確認の必須指摘は本文を共有せず全体の判定に残す(self):
        for first in (True, False):
            env = self.first(api="必須" if first else None)
            if not first:
                self.save(env, "retry", "必須")
            overall = self.review("claude-first", env)
            self.assertNotIn(PRIVATE, str(env))
            self.assertNotIn(PRIVATE, overall.request()[0])
            self.assertEqual(emit(overall)["status"], "findings")

    def test_同じ版でも別の実行や別の対象を採用しない(self):
        env = self.first()
        for key, value in STAMP.items():
            with self.subTest(key=key), self.assertRaises(Stopped):
                self.review("claude-first", dict(env, **{key: "e" * len(value)}))
        for wrong in ("", "{", "null", env["PROOF_UI"]):
            with self.assertRaises(Stopped):
                self.review("claude-first", dict(env, PROOF_API=wrong))

    def test_分野の根拠が不足または不正なら止める(self):
        env = self.first()
        proof = json.loads(env["PROOF_API"])
        first, second = proof[2]
        cases = [[first], [first, first]]
        for index, invalid in enumerate(("src/Item.tsx", False, PRIVATE, PRIVATE, PRIVATE)):
            bad = second.copy()
            bad[index] = invalid
            cases.append([first, bad])
        cases.append([first, [second[0], 0, *second[2:]]])
        for rows in cases:
            with self.subTest(rows=rows), self.assertRaises(Stopped):
                self.review("claude-first", dict(env, PROOF_API=json.dumps([*proof[:2], rows])))


if __name__ == "__main__":
    unittest.main()
