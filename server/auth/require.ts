import { createMiddleware } from 'hono/factory'

import type { AppEnv } from '../env'
import { readSession } from './session'

/** ログインした人だけを通す。通ったら c.get('user') で読める */
export const requireUser = createMiddleware<AppEnv>(async (c, next) => {
  if (!c.env.SESSION_PEPPER) {
    return c.json({ error: { code: 'unauthorized', message: 'ログインしてください' } }, 401)
  }
  const user = await readSession(c)
  if (!user)
    return c.json({ error: { code: 'unauthorized', message: 'ログインしてください' } }, 401)
  c.set('user', user)
  await next()
})
