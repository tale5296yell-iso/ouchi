import { type Context, Hono } from 'hono'

import { requireMember, requireUser } from '../auth/require'
import type { AppEnv, Bindings } from '../env'
import { nowSec, randomToken } from '../lib/crypto'

/*
 * 非公開のファイル（写真）の共通の仕組み（4-0）。Todo の写真（4-7）と日用品の商品の写真（5-1）が使う。
 * - 中身は非公開の R2（PRIVATE_ASSETS）に、推測されにくいキーで置く。ログインの後だけ、この API から渡す
 * - 見える範囲・変えられる人は付けた先（親）に従う（個人用の Todo の写真は本人だけ）
 * - 縮める・位置などの情報（EXIF）を消す・サムネイルを作るのは端末（src/attach/image.ts）。
 *   サーバーは種類と大きさだけを確かめる
 * - 消すと印を付け、R2 の中身は毎日の Cron が消す（親の Todo を消したときも）
 */
export const attachments = new Hono<AppEnv>()
attachments.use('*', requireUser, requireMember)

type C = Context<AppEnv>
const bad = (c: C, message: string) => c.json({ error: { code: 'bad_request', message } }, 400)
const notFound = (c: C) => c.json({ error: { code: 'not_found', message: '見つかりません' } }, 404)
const forbidden = (c: C) =>
  c.json(
    {
      error: {
        code: 'forbidden',
        message: '写真を変えられるのは、この Todo を変えられる人だけです',
      },
    },
    403,
  )

const MIMES = ['image/jpeg', 'image/png', 'image/webp']
export const MAX_BYTES = 5 * 1024 * 1024
const MAX_THUMB_BYTES = 300 * 1024
const MAX_PER_PARENT = 10

/** 親が見えるか・変えられるか。Todo と日用品（5-1） */
async function parentAccess(c: C, type: string, id: string) {
  if (type === 'item') {
    // 日用品は家族の共有の物（こんだての「家にあるもの」の行）。家族のだれでも見て変えられる
    const item = await c.env.DB.prepare(
      `SELECT 1 FROM kondate_shopping_items
        WHERE family_id = ? AND id = ? AND list = 'home' AND deleted_at_ms IS NULL`,
    )
      .bind(c.get('me').familyId, id)
      .first()
    return item ? { canEdit: true } : null
  }
  if (type !== 'todo') return null
  const t = await c.env.DB.prepare(
    `SELECT kind, owner_user_id AS owner FROM todos
      WHERE id = ? AND family_id = ? AND deleted_at IS NULL
        AND NOT (kind = 'personal' AND owner_user_id != ?)`,
  )
    .bind(id, c.get('me').familyId, c.get('user').id)
    .first<{ kind: string; owner: string }>()
  if (!t) return null
  const canEdit =
    t.kind === 'personal' ? t.owner === c.get('user').id : c.get('me').role !== 'child'
  return { canEdit }
}

type Row = {
  id: string
  parent_type: string
  parent_id: string
  r2_key: string
  thumb_r2_key: string | null
  mime: string
  bytes: number
  owner_user_id: string
  created_at: number
}

async function findRow(c: C, id: string) {
  return c.env.DB.prepare(
    `SELECT id, parent_type, parent_id, r2_key, thumb_r2_key, mime, bytes, owner_user_id, created_at
       FROM attachments WHERE id = ? AND family_id = ? AND deleted_at IS NULL`,
  )
    .bind(id, c.get('me').familyId)
    .first<Row>()
}

attachments.get('/', async (c) => {
  const type = c.req.query('parentType') ?? ''
  const parentId = c.req.query('parentId') ?? ''
  const access = await parentAccess(c, type, parentId)
  if (!access) return notFound(c)
  const rows = await c.env.DB.prepare(
    `SELECT id, mime, bytes, created_at AS createdAt, thumb_r2_key IS NOT NULL AS hasThumb
       FROM attachments WHERE family_id = ? AND parent_type = ? AND parent_id = ? AND deleted_at IS NULL
      ORDER BY created_at, rowid`,
  )
    .bind(c.get('me').familyId, type, parentId)
    .all<{ hasThumb: number }>()
  c.header('Cache-Control', 'no-store')
  return c.json({
    attachments: rows.results.map((r) => ({ ...r, hasThumb: r.hasThumb === 1 })),
    canEdit: access.canEdit,
  })
})

/** 本文は multipart：file（縮めた画像）と、あれば thumb（サムネイル） */
attachments.post('/', async (c) => {
  const bucket = c.env.PRIVATE_ASSETS
  if (!bucket)
    return c.json({ error: { code: 'not_configured', message: '写真の保存先がありません' } }, 503)
  const type = c.req.query('parentType') ?? ''
  const parentId = c.req.query('parentId') ?? ''
  const access = await parentAccess(c, type, parentId)
  if (!access) return notFound(c)
  if (!access.canEdit) return forbidden(c)
  const body = await c.req.parseBody().catch(() => null)
  const file = body?.file
  const thumb = body?.thumb
  if (!(file instanceof File) || !MIMES.includes(file.type)) return bad(c, '写真を選んでください')
  if (file.size === 0 || file.size > MAX_BYTES) return bad(c, '写真が大きすぎます（5MB まで）')
  if (
    thumb !== undefined &&
    (!(thumb instanceof File) || !MIMES.includes(thumb.type) || thumb.size > MAX_THUMB_BYTES)
  )
    return bad(c, 'サムネイルを確かめてください')
  const n = await c.env.DB.prepare(
    `SELECT count(*) AS n FROM attachments
      WHERE family_id = ? AND parent_type = ? AND parent_id = ? AND deleted_at IS NULL`,
  )
    .bind(c.get('me').familyId, type, parentId)
    .first<{ n: number }>()
  if ((n?.n ?? 0) >= MAX_PER_PARENT) return bad(c, `写真は${MAX_PER_PARENT}枚までです`)

  const id = crypto.randomUUID()
  const key = `att/${c.get('me').familyId}/${randomToken(24)}`
  const thumbKey = thumb instanceof File ? `${key}.thumb` : null
  await bucket.put(key, await file.arrayBuffer(), { httpMetadata: { contentType: file.type } })
  if (thumbKey && thumb instanceof File)
    await bucket.put(thumbKey, await thumb.arrayBuffer(), {
      httpMetadata: { contentType: thumb.type },
    })
  await c.env.DB.prepare(
    `INSERT INTO attachments (id, family_id, owner_user_id, parent_type, parent_id, r2_key, thumb_r2_key, mime, bytes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      c.get('me').familyId,
      c.get('user').id,
      type,
      parentId,
      key,
      thumbKey,
      file.type,
      file.size,
      nowSec(),
    )
    .run()
  return c.json({ id }, 201)
})

attachments.get('/:id/file', async (c) => {
  const row = await findRow(c, c.req.param('id'))
  if (!row || !(await parentAccess(c, row.parent_type, row.parent_id))) return notFound(c)
  const key = c.req.query('thumb') === '1' && row.thumb_r2_key ? row.thumb_r2_key : row.r2_key
  const obj = await c.env.PRIVATE_ASSETS?.get(key)
  if (!obj) return notFound(c)
  return new Response(obj.body, {
    headers: {
      'Content-Type': row.mime,
      // 端末や途中の控えに残さない（家族の写真のため）
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': 'inline',
    },
  })
})

attachments.delete('/:id', async (c) => {
  const row = await findRow(c, c.req.param('id'))
  const access = row && (await parentAccess(c, row.parent_type, row.parent_id))
  if (!row || !access) return notFound(c)
  if (!access.canEdit) return forbidden(c)
  await c.env.DB.prepare(
    'UPDATE attachments SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL',
  )
    .bind(nowSec(), row.id)
    .run()
  return c.json({ ok: true })
})

/**
 * 毎日の Cron：消した写真と、親の Todo を消した写真の、R2 の中身と行を消す。
 * 1回に limit 件まで（残りは次の日）
 */
export async function purgeAttachments(
  env: Pick<Bindings, 'DB' | 'PRIVATE_ASSETS'>,
  now: number,
  limit = 200,
): Promise<number> {
  const bucket = env.PRIVATE_ASSETS
  if (!bucket) return 0
  await env.DB.prepare(
    `UPDATE attachments SET deleted_at = ?
      WHERE deleted_at IS NULL AND parent_type = 'todo'
        AND NOT EXISTS (SELECT 1 FROM todos t WHERE t.id = attachments.parent_id AND t.deleted_at IS NULL)`,
  )
    .bind(now)
    .run()
  await env.DB.prepare(
    `UPDATE attachments SET deleted_at = ?
      WHERE deleted_at IS NULL AND parent_type = 'item'
        AND NOT EXISTS (SELECT 1 FROM kondate_shopping_items h
                         WHERE h.family_id = attachments.family_id AND h.id = attachments.parent_id
                           AND h.deleted_at_ms IS NULL)`,
  )
    .bind(now)
    .run()
  const rows = await env.DB.prepare(
    'SELECT id, r2_key, thumb_r2_key FROM attachments WHERE deleted_at IS NOT NULL LIMIT ?',
  )
    .bind(limit)
    .all<{ id: string; r2_key: string; thumb_r2_key: string | null }>()
  for (const r of rows.results) {
    await bucket.delete([r.r2_key, ...(r.thumb_r2_key ? [r.thumb_r2_key] : [])])
    await env.DB.prepare('DELETE FROM attachments WHERE id = ?').bind(r.id).run()
  }
  return rows.results.length
}
