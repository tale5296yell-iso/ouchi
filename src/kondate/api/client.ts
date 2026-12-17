/**
 * こんだての API の失敗（旧 kondate-ui の src/api/client.ts）。画面では QueryBoundary が「再試行」つきで表示する。
 * closed はこんだてがこの家族でまだ使えない（利用開始の印が無い）とき。
 */
export class ApiError extends Error {
  readonly kind: 'network' | 'server' | 'unauthorized' | 'closed'

  constructor(message: string, kind: ApiError['kind'] = 'server') {
    super(message)
    this.name = 'ApiError'
    this.kind = kind
  }
}
