/** Worker のバインディング。R2 は、使う PR で足す */
export type Bindings = {
  ASSETS: Fetcher
  /** 家族のデータ（D1）。仮公開も本番と同じ DB */
  DB: D1Database
  /** 本番の URL（例 https://ouchi.kondate-home.workers.dev）。Google の戻り先はここだけ（wrangler.jsonc の vars） */
  APP_ORIGIN: string
  /* 秘密の値（いそが入れる。docs/HANDOFF.md） */
  GOOGLE_CLIENT_ID: string
  GOOGLE_CLIENT_SECRET: string
  /** セッションなどの合言葉をハッシュにするときに混ぜる値 */
  SESSION_PEPPER: string
  /** 最初の管理者のメール（カンマ区切り） */
  ADMIN_EMAILS: string
}

/** 家族の中の本人（requireMember を通った後だけ） */
export type MemberRef = { memberId: string; familyId: string; role: 'admin' | 'adult' | 'child' }

export type Variables = {
  me: MemberRef
  /** ログインした人（requireUser を通った後だけ） */
  user: { id: string; email: string; displayName: string }
}

export type AppEnv = { Bindings: Bindings; Variables: Variables }
