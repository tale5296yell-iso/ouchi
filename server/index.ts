import { Hono } from 'hono'
import { csrf } from 'hono/csrf'
import { HTTPException } from 'hono/http-exception'

import { auth } from './auth/routes'
import type { AppEnv } from './env'
import { family } from './family/routes'
import { me } from './me'

/*
 * おうちの API（/api/*）。画面のファイルは wrangler.jsonc の assets が Worker を通さずに配る。
 * エラーはすべて { error: { code, message } } の形で返す。
 */
export const app = new Hono<AppEnv>().basePath('/api')

app.use(csrf())

app.get('/health', (c) => c.json({ ok: true }))
app.route('/auth', auth)
app.route('/me', me)
app.route('/family', family)

app.notFound((c) => c.json({ error: { code: 'not_found', message: '見つかりません' } }, 404))
app.onError((err, c) => {
  // csrf() などが投げる 403 は、そのまま返す（500 にしない）
  if (err instanceof HTTPException) {
    return c.json(
      { error: { code: 'forbidden', message: err.message || '受け付けられません' } },
      err.status,
    )
  }
  console.error(err)
  return c.json({ error: { code: 'server_error', message: 'サーバーでエラーが起きました' } }, 500)
})

export default app
