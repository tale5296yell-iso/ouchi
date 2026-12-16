import { Hono } from 'hono'

import { requireUser } from './auth/require'
import type { AppEnv } from './env'
import { adminEmails } from './lib/admin'

/** GET /api/me：本人と、結び付いた家族のプロフィール（家族の作成と招待は PR 0-4） */
export const me = new Hono<AppEnv>()

me.get('/', requireUser, async (c) => {
  const user = c.get('user')
  const member = await c.env.DB.prepare(
    `SELECT m.id, m.family_id, m.role, m.display_name, m.color, m.short_label, f.name AS family_name
       FROM members m JOIN families f ON f.id = m.family_id
      WHERE m.user_id = ? AND m.deleted_at IS NULL`,
  )
    .bind(user.id)
    .first<{
      id: string
      family_id: string
      role: string
      display_name: string
      color: string
      short_label: string
      family_name: string
    }>()
  const isAdmin = member ? member.role === 'admin' : adminEmails(c.env).includes(user.email)
  return c.json({
    user,
    isAdmin,
    member: member
      ? {
          id: member.id,
          role: member.role,
          displayName: member.display_name,
          color: member.color,
          shortLabel: member.short_label,
          family: { id: member.family_id, name: member.family_name },
        }
      : null,
  })
})
