/** Worker のバインディング */
export type Bindings = {
  ASSETS: Fetcher
  /** 家族のデータ（D1）。仮公開も本番と同じ DB */
  DB: D1Database
  /** セッションなどの合言葉をハッシュにするときに混ぜる値（秘密の値） */
  SESSION_PEPPER: string
  /**
   * 非公開の素材（家と車の画像）を置く R2。ログインの後だけ API から渡す（server/assets/routes.ts）。
   * まだ無ければ画像を出さない
   */
  PRIVATE_ASSETS?: R2Bucket
  /** Web Push の送り手の鍵（VAPID。P-256 の JWK の文字列。秘密の値） */
  VAPID_KEY?: string
  /** こんだての AI（Anthropic）の鍵（秘密の値。いそが入れる）。本番の公開先でだけ使う（server/kondate/ai.ts） */
  ANTHROPIC_API_KEY?: string
  /** こんだての AI の月の上限（円、家族ごと）。既定 1000 */
  AI_MONTHLY_LIMIT_YEN?: string
}

/** 家族の中の本人（requireMember を通った後だけ） */
export type MemberRef = { memberId: string; familyId: string; role: 'admin' | 'adult' | 'child' }

export type Variables = {
  me: MemberRef
  /** ログインした人（requireUser を通った後だけ） */
  user: { id: string; loginId: string; displayName: string }
}

export type AppEnv = { Bindings: Bindings; Variables: Variables }
