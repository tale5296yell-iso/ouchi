/** Worker のバインディング。D1・R2・秘密の値は、使う PR で足す */
export type Bindings = {
  ASSETS: Fetcher
}

export type AppEnv = { Bindings: Bindings }
