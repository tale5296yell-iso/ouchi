"""python3 scripts/test-image-scope.py で実行。外部へのアクセスは不要。

追加画像が多い差分で、既存の4分野（storage・api・ui・regression）の担当が偏らない契約の検査。
scripts/test-scope-plan.py と同じく plan(files) だけを使う。特定の画像の割当順には依存しない。
"""

from pathlib import Path
import random
import sys
import unittest

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / ".github/scripts"))
from scope_plan import FOCUS, plan


MAX_PER_GROUP = 21


def images(count, prefix="src/guide/shot"):
    # 追加されたバイナリ画像。patch のキーは付かない。
    return {
        f"{prefix}-{i:02d}.webp": {"status": "added", "changes": 0}
        for i in range(count)
    }


def codes(count=11):
    return {f"src/home/Screen{i}.tsx": {"status": "modified", "changes": 30} for i in range(count)}


def tests(count=7):
    return {f"src/home/Screen{i}.test.tsx": {"status": "modified", "changes": 20} for i in range(count)}


def paths_of(groups):
    return [p for names in groups.values() for p in names]


def original_scope(path, row):
    # 画像が1枚だけなら分散しない。その担当を「本来の担当」とする。
    return next(k for k, names in plan({path: row}).items() if path in names)


class ImageScope(unittest.TestCase):
    def setUp(self):
        self.code = codes()
        self.test = tests()
        self.imgs = images(64)
        self.files = {**self.code, **self.test, **self.imgs}

    def check_invariants(self, files, groups):
        self.assertEqual(set(groups), set(FOCUS))
        flat = paths_of(groups)
        self.assertEqual(len(flat), len(set(flat)), "担当が重なっている")
        self.assertEqual(sorted(flat), sorted(files), "ファイルの漏れや余り")
        for names in groups.values():
            self.assertEqual(names, sorted(names))

    def test_大量の追加画像を既存の4分野へ重ならず分ける(self):
        groups = plan(self.files)
        self.check_invariants(self.files, groups)
        self.assertEqual(len(paths_of(groups)), 82)
        for key, names in groups.items():
            self.assertLessEqual(len(names), MAX_PER_GROUP, key)

    def test_コードとテストは元の担当のまま(self):
        groups = plan(self.files)
        self.assertTrue(set(self.code) <= set(groups["ui"]))
        self.assertTrue(set(self.test) <= set(groups["regression"]))
        for key in ("storage", "api"):
            self.assertFalse(set(groups[key]) & (set(self.code) | set(self.test)))

    def test_入力順によらず同じ結果(self):
        expected = plan(self.files)
        names = list(self.files)
        orders = [names[::-1], sorted(names, key=lambda n: n[::-1])]
        for seed in range(5):
            shuffled = names[:]
            random.Random(seed).shuffle(shuffled)
            orders.append(shuffled)
        for order in orders:
            self.assertEqual(plan({n: self.files[n] for n in order}), expected)

    def test_画像が11枚以下なら分散しない(self):
        for count in (1, 5, 10, 11):
            files = {**self.code, **self.test, **images(count)}
            groups = plan(files)
            self.check_invariants(files, groups)
            self.assertEqual(groups["storage"], [])
            self.assertEqual(groups["api"], [])
            self.assertEqual(groups["ui"], sorted({**self.code, **images(count)}))
            self.assertEqual(groups["regression"], sorted(self.test))

    def test_境界の12枚からは分散する(self):
        files = {**self.code, **self.test, **images(12)}
        groups = plan(files)
        self.check_invariants(files, groups)
        self.assertEqual(len(paths_of(groups)), 30)
        # 画面コード11件に画像12枚を足すと ui だけで 23 件。上限の21件を超えない。
        for key, names in groups.items():
            self.assertLessEqual(len(names), MAX_PER_GROUP, key)
        self.assertTrue(set(self.code) <= set(groups["ui"]))
        self.assertTrue(set(self.test) <= set(groups["regression"]))

    def test_画像だけでも重ならず上限内(self):
        files = images(64)
        groups = plan(files)
        self.check_invariants(files, groups)
        for names in groups.values():
            self.assertLessEqual(len(names), MAX_PER_GROUP)

    def test_対象外のファイルは画像が多くても本来の担当(self):
        extras = {
            # 改名・削除・patch あり・SVG・テスト用の画像
            "src/guide/renamed.webp": {
                "status": "renamed", "previous_filename": "src/guide/old.webp", "changes": 0,
            },
            "src/guide/removed.webp": {"status": "removed", "changes": 0},
            "src/guide/patched.webp": {"status": "added", "changes": 3, "patch": "@@ -0,0 +1 @@\n+x"},
            "src/guide/icon.svg": {"status": "added", "changes": 0},
            "src/guide/test-fixture.webp": {"status": "added", "changes": 0},
            "e2e/shots/expected.webp": {"status": "added", "changes": 0},
            # API・保存の領域
            "server/events/routes.ts": {"status": "modified", "changes": 40},
            "server/auth.ts": {"status": "modified", "changes": 8},
            "migrations/0020_guide.sql": {"status": "added", "changes": 12},
            "server/db/guide.ts": {"status": "modified", "changes": 25},
            "src/ui/state/persist.ts": {"status": "modified", "changes": 9},
        }
        expected = {name: original_scope(name, row) for name, row in extras.items()}
        self.assertEqual(expected["src/guide/test-fixture.webp"], "regression")
        self.assertEqual(expected["server/events/routes.ts"], "api")
        self.assertEqual(expected["migrations/0020_guide.sql"], "storage")

        files = {**self.code, **self.test, **images(64), **extras}
        groups = plan(files)
        self.check_invariants(files, groups)
        where = {p: k for k, names in groups.items() for p in names}
        for name, scope in expected.items():
            self.assertEqual(where[name], scope, name)

    def test_対象外が画像の64枚以上あっても担当を変えない(self):
        extras = {
            f"src/guide/old-{i:02d}.svg": {"status": "added", "changes": 0} for i in range(30)
        }
        extras.update({
            f"src/guide/gone-{i:02d}.webp": {"status": "removed", "changes": 0} for i in range(20)
        })
        extras.update({
            f"src/guide/patch-{i:02d}.webp": {"status": "added", "changes": 2, "patch": "@@"}
            for i in range(14)
        })
        expected = {name: original_scope(name, row) for name, row in extras.items()}
        files = {**self.code, **self.test, **images(64), **extras}
        groups = plan(files)
        self.check_invariants(files, groups)
        where = {p: k for k, names in groups.items() for p in names}
        for name, scope in expected.items():
            self.assertEqual(where[name], scope, name)

    def test_対象外だけなら画像が少ないときと同じ(self):
        # 対象の追加画像が11枚以下なら、対象外が何枚あっても分散しない。
        extras = {
            f"src/guide/old-{i:02d}.svg": {"status": "added", "changes": 0} for i in range(64)
        }
        files = {**self.code, **images(11), **extras}
        groups = plan(files)
        self.check_invariants(files, groups)
        self.assertEqual(groups["storage"], [])
        self.assertEqual(groups["api"], [])
        self.assertEqual(groups["ui"], sorted(files))


if __name__ == "__main__":
    unittest.main()
