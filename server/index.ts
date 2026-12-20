import { Hono } from 'hono'
import { csrf } from 'hono/csrf'
import { HTTPException } from 'hono/http-exception'

import { assets } from './assets/routes'
import { attachments, purgeAttachments } from './attachments/routes'
import { auth } from './auth/routes'
import { extendCarRules } from './car/cron'
import { car } from './car/routes'
import type { AppEnv } from './env'
import { events } from './events/routes'
import { family } from './family/routes'
import { planGarbage } from './garbage/notify'
import { garbage } from './garbage/routes'
import { home } from './home/routes'
import { kondate } from './kondate/routes'
import { nowSec } from './lib/crypto'
import { me } from './me'
import { planCarReminders } from './notify/car'
import { planEventReminders } from './notify/events'
import { notify } from './notify/routes'
import { planPrep } from './prep/notify'
import { prep } from './prep/routes'
import { dispatchDue, push } from './push/routes'
import { todos } from './todos/routes'
import { weather } from './weather/routes'

/*
 * おうちの API（/api/*）。画面のファイルは wrangler.jsonc の assets が Worker を通さずに配る。
 * エラーはすべて { error: { code, message } } の形で返す。
 */
/** 毎日1回の Cron（wrangler.jsonc の triggers と同じ文字列）。Worker の入口から文字列は公開できない。 */
const DAILY_CRON = '17 18 * * *'

export const app = new Hono<AppEnv>().basePath('/api')

app.use(csrf())

app.get('/health', (c) => c.json({ ok: true }))
app.route('/auth', auth)
app.route('/me', me)
app.route('/family', family)
app.route('/home', home)
app.route('/events', events)
app.route('/car', car)
app.route('/assets', assets)
app.route('/attachments', attachments)
app.route('/todos', todos)
app.route('/kondate', kondate)
app.route('/push', push)
app.route('/notify', notify)
app.route('/garbage', garbage)
app.route('/prep', prep)
app.route('/weather', weather)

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

/** 毎分：予定・車の予約・ゴミ出し・明日の準備の通知を送信箱に入れてから、送る時刻を過ぎた物を送る */
async function everyMinute(env: AppEnv['Bindings'], now: number) {
  for (const [name, plan] of [
    ['予定', planEventReminders],
    ['車の予約', planCarReminders],
    ['ゴミ出し', planGarbage],
    ['明日の準備', planPrep],
  ] as const) {
    try {
      await plan(env.DB, now)
    } catch (e) {
      console.error(`${name}の通知の準備が失敗`, e)
    }
  }
  await dispatchDue(env, now)
}

export default {
  fetch: app.fetch,
  /** Cron（wrangler.jsonc の triggers）：送る時刻を過ぎた通知を送る */
  async scheduled(event: ScheduledController, env: AppEnv['Bindings'], ctx: ExecutionContext) {
    if (event.cron === DAILY_CRON) {
      ctx.waitUntil(extendCarRules(env, nowSec()))
      ctx.waitUntil(purgeAttachments(env, nowSec()))
    } else ctx.waitUntil(everyMinute(env, nowSec()))
  },
} satisfies ExportedHandler<AppEnv['Bindings']>
