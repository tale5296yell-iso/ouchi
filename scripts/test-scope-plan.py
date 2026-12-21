"""python3 scripts/test-scope-plan.py で実行。外部へのアクセスは不要。"""

from pathlib import Path
import re
import sys
import unittest

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / ".github/scripts"))
from scope_plan import plan, prompt


BASE, HEAD = "b" * 40, "a" * 40
PREFIX = f"git diff --no-ext-diff --no-textconv {BASE}...{HEAD} -- "


class ScopePlan(unittest.TestCase):
    def setUp(self):
        self.files = {
            "migrations/0019_links.sql": {"changes": 11},
            "server/events/links.ts": {"changes": 55},
            "server/menu/links.ts": {"changes": 245},
            "server/menu/routes.ts": {"changes": 2},
            "server/migrations.test.ts": {"changes": 13},
            "src/prep/Links.tsx": {"changes": 206},
            "src/prep/useLinks.ts": {"changes": 165},
            "src/prep/Links.test.tsx": {"changes": 126},
        }
        self.groups = plan(self.files)

    def test_担当を重ねずテストを優先する(self):
        self.assertEqual(self.groups, {
            "storage": ["migrations/0019_links.sql"],
            "api": ["server/events/links.ts", "server/menu/links.ts", "server/menu/routes.ts"],
            "ui": ["src/prep/Links.tsx", "src/prep/useLinks.ts"],
            "regression": ["server/migrations.test.ts", "src/prep/Links.test.tsx"],
        })
        for key, names in {
            "storage": ["server/repo.ts", "server/db/a.ts", "src/ui/state/persist.ts",
                        "src/systems/storage.ts", "src/sync/load.ts", "src/data/saveSchema.ts",
                        "src/hooks/useSync.ts", "src/ui/device/deviceStorage.ts"],
            "api": ["src/api/a.ts", "server/auth.ts", "src/auth/session.ts"],
            "ui": ["src/ui/Welcome.tsx", "web/Main.vue"],
            "regression": ["src/db/__tests__/a.ts", "e2e/ui.spec.ts", "new-file"],
        }.items():
            self.assertEqual(plan(dict.fromkeys(names))[key], sorted(names))

    def test_担当の固定コマンドだけを許可して長い差分を分ける(self):
        for key, names in self.groups.items():
            message, tools = prompt(key, self.groups, BASE, HEAD, self.files)
            self.assertNotIn("\n", message + tools)
            commands = re.findall(r"`([^`]+)`", message)
            for cmd in commands:
                self.assertTrue(cmd.startswith(PREFIX))
            self.assertEqual(tools, "Read,Glob,Grep," + "".join(f"Bash({c})," for c in commands))
            self.assertEqual(" ".join(c[len(PREFIX):] for c in commands).split(), names)
            if key == "api":
                self.assertEqual(len(commands), 3)

    def test_再確認では不足した複数分野だけを渡す(self):
        missing = {key: self.groups[key] for key in ("ui", "regression")}
        message, tools = prompt("retry", missing, BASE, HEAD, self.files)
        for key, names in self.groups.items():
            for name in names:
                self.assertEqual(name in message, key in missing)
                self.assertEqual(name in tools, key in missing)

    def test_全体の確認では非空の各分野の根拠を求める(self):
        groups = dict(self.groups, storage=[])
        message, tools = prompt("overall", groups, BASE, HEAD, self.files)
        self.assertEqual(tools, "Read,Glob,Grep,")
        self.assertIn("各分野で少なくとも1つ", message)
        self.assertNotIn("migrations/0019_links.sql", message)
        for names in groups.values():
            for name in names:
                self.assertIn(name, message)

    def test_改名の両側を同じ差分で確認する(self):
        files = {"src/new.ts": {"previous_filename": "src/old.ts"}}
        _, tools = prompt("ui", plan(files), BASE, HEAD, files)
        self.assertEqual(tools, f"Read,Glob,Grep,Bash({PREFIX}src/new.ts src/old.ts),")

    def test_全体の確認でも削除分の根拠を読める(self):
        files = {"src/old.ts": {"status": "removed"}, "server/routes.ts": {"status": "modified"}}
        message, tools = prompt("overall", plan(files), BASE, HEAD, files)
        self.assertIn("削除分", message)
        self.assertEqual(tools, f"Read,Glob,Grep,Bash({PREFIX}src/old.ts),")

    def test_不正な版やパスでは依頼を作らない(self):
        with self.assertRaises(ValueError):
            prompt("ui", self.groups, BASE, HEAD + "\n")
        with self.assertRaises(ValueError):
            prompt("retry", {}, BASE, HEAD)
        for bad in ("", "src/a b", "src/*", "../other", "a\nkey=123", "foo),Bash(bar", "x;echo"):
            for files in ({bad: {}}, {"src/a.ts": {"previous_filename": bad}}):
                with self.assertRaises(ValueError):
                    prompt("retry", plan(files), BASE, HEAD, files)


if __name__ == "__main__":
    unittest.main()
