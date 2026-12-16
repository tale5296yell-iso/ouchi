/** Worker のバインディング。R2・秘密の値は、使う PR で足す */
export type Bindings = {
  ASSETS: Fetcher
  /** 家族のデータ（D1）。仮公開も本番と同じ DB */
  DB: D1Database
}

export type AppEnv = { Bindings: Bindings }
