"""分野別の確認を、同じ PR・実行・版の中でだけ集約する。"""

import json
import subprocess

from scope_plan import FOCUS, plan, prompt, review_sections


def compact(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":"))


def changed_files(url, expected):
    pages = json.loads(subprocess.check_output(
        ["gh", "api", url + "/files?per_page=100", "--paginate", "--slurp"]))
    rows = [row for page in pages for row in page]
    files = {row["filename"]: row for row in rows}
    if not files or len(files) != expected or len(rows) != expected:
        raise ValueError("変更一覧が不完全です。")
    return files


class Review:
    def __init__(self, env, files, schema, stop):
        self.job = env["GITHUB_JOB"]
        self.scope = self.job.removeprefix("scope-") if self.job.startswith("scope-") else "overall"
        self.files = files
        self.groups = plan(files)
        self.stamp = [env[k] for k in ("REPO", "PR", "GITHUB_RUN_ID", "GITHUB_RUN_ATTEMPT",
                                      "BASE_SHA", "HEAD_SHA")]
        self.fields = schema["properties"]["checks"]["items"]["properties"]
        self.stop = stop
        self.prior = []
        self.recheck = []
        if self.scope in FOCUS:
            self.paths = set(self.groups[self.scope])
            return
        # GitHub のジョブ出力は欠落することがある。必須の本文は分野間で共有しない。
        for key in FOCUS:
            self._consume(env, key, self.groups[key])
        missing = {path for key in self.recheck for path in self.groups[key]}
        if self.recheck and any(row[-1] != "問題なし" for row in self.prior):
            stop("別の分野に指摘または注意があり、自動再確認を見送ります。")
        if self.scope == "retry":
            if not missing:
                stop("再確認する分野を特定できません。")
            self.paths = missing
            return
        if missing:
            self._consume(env, "retry", missing)
        elif env.get("PROOF_RETRY") or env.get("HAS_RETRY") == "true":
            stop("重複した再確認記録があります。")
        self.paths = set(files)
        if {row[0] for row in self.prior} != self.paths:
            stop("全分野の確認記録が揃いません。")

    def _consume(self, env, key, paths):
        try:
            proof = json.loads(env.get("PROOF_" + key.upper(), ""))
        except ValueError:
            self.stop("分野の記録がありません。" + key)
        if (not isinstance(proof, list) or len(proof) != 3 or proof[:2] != [self.stamp, key]):
            self.stop("記録の対象または実行が一致しません。" + key)
        rows = proof[2]
        has_result = env.get("HAS_" + key.upper()) == "true"
        if rows is None and key in FOCUS and paths and not has_result:
            self.recheck.append(key)
            return
        if not has_result or not isinstance(rows, list):
            self.stop("分野の完了結果がありません。" + key)
        seen = set()
        for r in rows:
            if (not isinstance(r, list) or len(r) != 5 or not isinstance(r[0], str)
                    or r[0] not in paths or type(r[1]) is not int or not 0 <= r[1] <= 2147483647
                    or (not r[1] and "patch" in self.files[r[0]])
                    or any(v not in self.fields[k]["enum"]
                           for k, v in zip(("focus", "basis", "verdict"), r[2:]))):
                self.stop("分野の根拠を照合できません。" + key)
            seen.add(r[0])
        if seen != set(paths):
            self.stop("分野の確認記録が不足しています。" + key)
        self.prior.extend(rows)

    @property
    def title(self):
        return FOCUS.get(self.scope, ("不足分野の再確認" if self.scope == "retry" else "全体の整合性",))[0]

    def request(self):
        groups = self.groups
        if self.scope == "retry":
            groups = {key: groups[key] for key in self.recheck}
        task, tools = prompt(self.scope, groups, *self.stamp[-2:], self.files)
        if self.scope == "overall":
            task += " 各担当の照合済み記録（ファイル、行、観点、根拠、判定） " + compact(self.prior)
        if len(task.encode()) > 64000 or len(tools.encode()) > 32000 or "\n" in task + tools:
            self.stop("分野の確認範囲が大きすぎます。")
        return task, tools

    def covered(self, checked):
        if self.scope == "overall":
            return all(checked.intersection(paths)
                       for _, _, paths in review_sections(self.groups, self.files))
        return checked == self.paths

    def emit(self, output, checks, required):
        # 再確認を許す場合だけ、未完了を示す null を記録。抜けた出力と区別する。
        rows = None if checks is None else [
            [r[k] for k in ("file", "line", "focus", "basis", "verdict")] for r in checks
        ]
        if self.scope != "overall":
            print("proof=" + compact([self.stamp, self.scope, rows]), file=output)
        if rows is None:
            return
        payload = dict(head=self.stamp[-1], scope=self.scope, complete=True, required=required)
        if self.scope == "retry":
            payload["covers"] = self.recheck
        print("result=" + compact(payload), file=output)
        findings = required or any(r[-1] == "必須" for r in self.prior)
        print("status=" + ("findings" if findings else "clean"), file=output)
