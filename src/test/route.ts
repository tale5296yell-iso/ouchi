/** fetch を「メソッド URL」ごとの答えに差し替える。想定していない呼び出しは失敗にする */
export function route(handlers: Record<string, (init?: RequestInit) => Response>) {
  const calls: { key: string; body: unknown }[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const key = `${init?.method ?? 'GET'} ${url}`
      calls.push({ key, body: init?.body ? JSON.parse(String(init.body)) : undefined })
      const h = handlers[key] ?? handlers[`${init?.method ?? 'GET'} ${url.split('?')[0]}`]
      if (!h) throw new Error(`想定していない呼び出し：${key}`)
      return h(init)
    }),
  )
  return calls
}
