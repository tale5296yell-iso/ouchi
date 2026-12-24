import { useEffect, useState } from 'react'

const key = 'ouchi:wake-history'
const limit = 12
const results = [
  '端末が解除',
  '取得失敗',
  '取得を許可されず',
  '自動で復旧',
  '操作で復旧',
  '再表示で取得',
  '自動再試行を終了',
] as const
type Result = (typeof results)[number]
type Entry = { time: number; result: Result }

function read(): Entry[] {
  try {
    const entries = JSON.parse(sessionStorage.getItem(key) ?? '[]')
    if (Array.isArray(entries))
      return entries
        .slice(0, limit)
        .filter((e) => Number.isFinite(e?.time) && results.includes(e.result))
        .map(({ time, result }) => ({ time, result }))
  } catch {
    // 保存できなくても起動中の記録は見られる。
  }
  return []
}

// 画面名、利用者、端末情報、例外メッセージは残さない。
export function useWakeHistory() {
  const [history, setHistory] = useState(read)
  useEffect(() => {
    try {
      if (history.length) sessionStorage.setItem(key, JSON.stringify(history))
      else sessionStorage.removeItem(key)
    } catch {
      // 保存の可否にかかわらず、消灯防止を続ける。
    }
  }, [history])

  function record(result: Result) {
    const time = Date.now()
    setHistory((previous) =>
      [{ time, result }, ...previous.filter((e) => e.time !== time || e.result !== result)].slice(
        0,
        limit,
      ),
    )
  }
  return { history, record, clearHistory: () => setHistory([]) }
}
