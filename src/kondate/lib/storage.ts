import { getScope, scopeName } from '@/kondate/scope'

/**
 * localStorage の安全な読み書き（旧 kondate-ui）。
 * 鍵は、利用者・所属・家族ごとに分けた名前にする（src/kondate/scope.ts。ログアウトなどでまとめて消す）。
 * 持ち主が決まっていない間は、読まず・書かない。
 */
function scoped(key: string): string | null {
  const s = getScope()
  return s ? `${scopeName(s)}:${key}` : null
}

export function readJson<T>(key: string): T | null {
  const k = scoped(key)
  if (!k) return null
  try {
    const raw = window.localStorage.getItem(k)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

export function writeJson(key: string, value: unknown): void {
  const k = scoped(key)
  if (!k) return
  try {
    window.localStorage.setItem(k, JSON.stringify(value))
  } catch {
    // 保存できなくても画面は動かす（その場合は再読み込みで消える）
  }
}

export function removeKey(key: string): void {
  const k = scoped(key)
  if (!k) return
  try {
    window.localStorage.removeItem(k)
  } catch {
    // 何もしない
  }
}
