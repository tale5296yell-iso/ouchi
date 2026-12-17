/**
 * localStorage の安全な読み書き。
 * プレビューの埋め込み表示などでは使えない・例外になることがあるので、失敗しても止まらないようにする。
 */
export function readJson<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

export function writeJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // 保存できなくても画面は動かす（その場合は再読み込みで消える）
  }
}

export function removeKey(key: string): void {
  try {
    window.localStorage.removeItem(key)
  } catch {
    // 何もしない
  }
}
