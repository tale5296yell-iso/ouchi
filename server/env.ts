/** Worker のバインディング。R2 は、使う PR で足す */
export type Bindings = {
  ASSETS: Fetcher
  /** 家族のデータ（D1）。仮公開も本番と同じ DB */
  DB: D1Database
  /** セッションなどの合言葉をハッシュにするときに混ぜる値（秘密の値） */
  SESSION_PEPPER: string
  /** Web Push の送り手の鍵（VAPID。P-256 の JWK の文字列。秘密の値） */
  VAPID_KEY?: string
}

/** 家族の中の本人（requireMember を通った後だけ） */
export type MemberRef = { memberId: string; familyId: string; role: 'admin' | 'adult' | 'child' }

export type Variables = {
  me: MemberRef
  /** ログインした人（requireUser を通った後だけ） */
  user: { id: string; loginId: string; displayName: string }
}

export type AppEnv = { Bindings: Bindings; Variables: Variables }
