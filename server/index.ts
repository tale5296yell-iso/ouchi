import { Hono } from 'hono'
import { csrf } from 'hono/csrf'
import { HTTPException } from 'hono/http-exception'

import { assets } from './assets/routes'
import { auth } from './auth/routes'
import { extendCarRules } from './car/cron'
import { car } from './car/routes'
import type { AppEnv } from './env'
import { events } from './events/routes'
import { family } from './family/routes'
import { kondate } from './kondate/routes'
import { nowSec } from './lib/crypto'
import { me } from './me'
import { dispatchDue, push } from './push/routes'
import { todos } from './todos/routes'

/*
 * おうちの API（/api/*）。画面のファイルは wrangler.jsonc の assets が Worker を通さずに配る。
 * エラーはすべて { error: { code, message } } の形で返す。
 */
/** 毎日1回の Cron（wrangler.jsonc の triggers と同じ文字列） */
export const DAILY_CRON = '17 18 * * *'

export const app = new Hono<AppEnv>().basePath('/api')

app.use(csrf())

app.get('/health', (c) => c.json({ ok: true }))
app.route('/auth', auth)
app.route('/me', me)
app.route('/family', family)
app.route('/events', events)
app.route('/car', car)
app.route('/assets', assets)
app.route('/todos', todos)
app.route('/kondate', kondate)
app.route('/push', push)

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

export default {
  fetch: app.fetch,
  /** Cron（wrangler.jsonc の triggers）：送る時刻を過ぎた通知を送る */
  async scheduled(event: ScheduledController, env: AppEnv['Bindings'], ctx: ExecutionContext) {
    if (event.cron === DAILY_CRON) ctx.waitUntil(extendCarRules(env, nowSec()))
    else ctx.waitUntil(dispatchDue(env, nowSec()))
  },
} satisfies ExportedHandler<AppEnv['Bindings']>
