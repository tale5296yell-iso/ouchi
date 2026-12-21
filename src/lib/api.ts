import { wipeKondateDevice } from '@/kondate/scope'
import { clearEventCache } from '@/schedule/cache'

/** API を呼ぶ。失敗したら、サーバーの決まった形のエラーの文を投げる */
export class ApiError extends Error {
  status: number
  /** エラーの応答の中身（409 のときの最新の予定など） */
  data: Record<string, unknown>
  constructor(status: number, message: string, data: Record<string, unknown> = {}) {
    super(message)
    this.status = status
    this.data = data
  }
}

export async function api<T>(
  path: string,
  init: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method: init.method ?? 'GET',
      credentials: 'same-origin',
      headers:
        init.body === undefined
          ? init.headers
          : { ...init.headers, 'content-type': 'application/json' },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    })
  } catch {
    throw new ApiError(0, 'サーバーにつながりませんでした')
  }
  const data = (await res.json().catch(() => ({}))) as {
    error?: { message?: string; code?: string }
  }
  if (!res.ok) {
    // ログインが切れたら、端末の予定の控えを全部消す（architecture.md 4.3）
    if (res.status === 401 || data.error?.code === 'no_family') {
      if (res.status === 401) clearEventCache()
      void wipeKondateDevice()
    }
    throw new ApiError(res.status, data.error?.message ?? 'うまくいきませんでした', data)
  }
  return data as T
}
