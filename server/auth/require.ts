import { createMiddleware } from 'hono/factory'

import type { AppEnv, MemberRef } from '../env'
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

/** 家族に入っている人だけ（requireUser の後に置く）。通ったら c.get('me') で読める */
export const requireMember = createMiddleware<AppEnv>(async (c, next) => {
  const me = await c.env.DB.prepare(
    `SELECT id AS memberId, family_id AS familyId, role FROM members
      WHERE user_id = ? AND deleted_at IS NULL`,
  )
    .bind(c.get('user').id)
    .first<MemberRef>()
  if (!me) return c.json({ error: { code: 'no_family', message: '家族に入っていません' } }, 403)
  c.set('me', me)
  await next()
})
