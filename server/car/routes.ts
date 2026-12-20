import { timingSafeEqual } from 'node:crypto'
import { type Context, Hono } from 'hono'

import { requireMember, requireUser } from '../auth/require'
import type { AppEnv } from '../env'
import { hashToken, nowSec } from '../lib/crypto'
import { DAY, MAX_RANGE } from '../lib/time'
import { blockedByRules } from './rules'
import { projectCarFor } from './share'
import { carConflict, carTimes, findCar, listCars, NO_OVERLAP } from './sql'

/*
 * 車の予約の API（PR 2-4）。予定に紐づく予約の作成・変更（返却・延長を除く）は、予定の API（server/events/routes.ts）が
 * 予定と同じ batch で行う。ここで作れるのは、予定に紐づかない予約だけ。
 * - 家族の大人だけが予約できる。変更・取消は予約した本人だけ
 * - 重なりの判定と書き込みは1つの文（architecture.md の 3.4）。重なれば 409 と、重なった予約（一覧と同じ形）
 */
export const car = new Hono<AppEnv>()
car.use('*', requireUser, requireMember)
car.use('*', async (c, next) => {
  await next()
  c.header('Cache-Control', 'no-store')
})

type C = Context<AppEnv>
const bad = (c: C, message: string) => c.json({ error: { code: 'bad_request', message } }, 400)
const notFound = (c: C) => c.json({ error: { code: 'not_found', message: '見つかりません' } }, 404)
const forbidden = (c: C, message: string) => c.json({ error: { code: 'forbidden', message } }, 403)

/** 単発の予約が、まだ行の無い先の繰り返しの車と重なるとき（決定 9-A：確定させない） */
const ruleConflict = (c: C) =>
  c.json(
    {
      error: { code: 'car_conflict', message: '繰り返しの車の予約と重なります' },
      conflicts: [],
    },
    409,
  )

/**
 * 本人の繰り返しの車で、ほかの予約と重なって確定していない回（conflict）。
 * 本人の予定なので件名も返す。家族の一覧・409 の判定には出さない
 */
car.get('/conflicts', async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT r.id, r.start_at AS startAt, r.end_at AS endAt, r.version, r.event_id AS eventId,
            r.occurrence_key AS occurrenceKey, e.title
       FROM car_reservations r JOIN events e ON e.id = r.event_id AND e.deleted_at IS NULL
      WHERE r.family_id = ? AND r.user_id = ? AND r.status = 'conflict' AND r.end_at > ?
      ORDER BY r.start_at`,
  )
    .bind(c.get('me').familyId, c.get('user').id, nowSec())
    .all()
  return c.json({ conflicts: rows.results })
})

/**
 * 重なった回を解消する。{ version, startAt, endAt } で空いた時間へ動かして確定（conflict → active）。
 * { version, off: true } で「この回は車なし」（conflict → cancelled と car_exceptions）。
 * 本人・版・重なりの条件を同じ1文に入れる（architecture.md の 3.4 の「解消の更新経路」）
 */
car.post('/:id/resolve', async (c) => {
  const id = c.req.param('id')
  const body = await c.req.json().catch(() => null)
  const me = c.get('me')
  const userId = c.get('user').id
  const row = await c.env.DB.prepare(
    `SELECT id, version, event_id AS eventId, occurrence_key AS occurrenceKey FROM car_reservations
      WHERE id = ? AND family_id = ? AND user_id = ? AND status = 'conflict'`,
  )
    .bind(id, me.familyId, userId)
    .first<{ id: string; version: number; eventId: string; occurrenceKey: number }>()
  if (!row) return notFound(c)
  if (!body || body.version !== row.version) return versionConflict(c)
  const db = c.env.DB
  const now = nowSec()
  const same = `EXISTS (SELECT 1 FROM car_reservations WHERE id = ? AND version = ? AND status = 'conflict')`
  if (body.off === true) {
    const results = await db.batch([
      db
        .prepare(
          `INSERT INTO car_exceptions (event_id, occurrence_key, created_at) SELECT ?, ?, ?
            WHERE ${same} ON CONFLICT DO NOTHING`,
        )
        .bind(row.eventId, row.occurrenceKey, now, id, row.version),
      // 規則の版を進め、同時に動いた Cron の古い追加を通さない
      db
        .prepare(
          `UPDATE car_rules SET rule_version = rule_version + 1, updated_at = ?
            WHERE event_id = ? AND ${same}`,
        )
        .bind(now, row.eventId, id, row.version),
      db
        .prepare(
          `UPDATE car_reservations SET status = 'cancelled', version = version + 1, updated_at = ?
            WHERE id = ? AND user_id = ? AND version = ? AND status = 'conflict'`,
        )
        .bind(now, id, userId, row.version),
    ])
    if (!results[results.length - 1]?.meta.changes) return versionConflict(c)
    return c.json({ ok: true })
  }
  const t = carTimes(body)
  if (!t) return bad(c, '車を使う時間を確かめてください')
  if (await blockedByRules(db, me.familyId, t.startAt, t.endAt, row.eventId)) {
    return ruleConflict(c)
  }
  const r = await db
    .prepare(
      `UPDATE car_reservations SET start_at = ?, end_at = ?, status = 'active',
              version = version + 1, updated_at = ?
        WHERE id = ? AND user_id = ? AND version = ? AND status = 'conflict' AND ${NO_OVERLAP}`,
    )
    .bind(t.startAt, t.endAt, now, id, userId, row.version, me.familyId, id, t.endAt, t.startAt)
    .run()
  if (!r.meta.changes) {
    const cur = await db
      .prepare('SELECT version FROM car_reservations WHERE id = ?')
      .bind(id)
      .first<{ version: number }>()
    return cur?.version !== row.version
      ? versionConflict(c)
      : carConflict(c, t.startAt, t.endAt, id)
  }
  return c.json({ ok: true })
})

car.get('/', async (c) => {
  const from = Number(c.req.query('from'))
  const to = Number(c.req.query('to'))
  if (!Number.isInteger(from) || !Number.isInteger(to) || from >= to || to - from > MAX_RANGE) {
    return bad(c, '期間を確かめてください')
  }
  return c.json({ reservations: await listCars(c, from, to) })
})

car.post('/', async (c) => {
  if (c.get('me').role === 'child') return forbidden(c, '車の予約は大人だけができます')
  const t = carTimes(await c.req.json().catch(() => null))
  if (!t) return bad(c, '車を使う時間を確かめてください')
  const me = c.get('me')
  if (await blockedByRules(c.env.DB, me.familyId, t.startAt, t.endAt)) return ruleConflict(c)
  const id = crypto.randomUUID()
  const now = nowSec()
  const r = await c.env.DB.prepare(
    `INSERT INTO car_reservations (id, family_id, user_id, start_at, end_at, status, created_at, updated_at)
     SELECT ?, ?, ?, ?, ?, 'active', ?, ? WHERE ${NO_OVERLAP}`,
  )
    .bind(
      id,
      me.familyId,
      c.get('user').id,
      t.startAt,
      t.endAt,
      now,
      now,
      me.familyId,
      '',
      t.endAt,
      t.startAt,
    )
    .run()
  if (!r.meta.changes) return carConflict(c, t.startAt, t.endAt)
  const rec = await findCar(c, id)
  return c.json({ reservation: rec && projectCarFor(c.get('user').id, rec) }, 201)
})

/** 本人の、予定に紐づかない予約を読む。だめなら応答を返す */
async function ownStandalone(c: C, id: string, version: unknown) {
  const rec = await findCar(c, id)
  if (!rec) return { res: notFound(c) }
  if (rec.userId !== c.get('user').id) {
    return { res: forbidden(c, '予約した本人だけが変えられます') }
  }
  if (rec.eventId) return { res: bad(c, '予定に付けた車は、予定から変えてください') }
  if (!Number.isInteger(version)) return { res: bad(c, '版を付けてください') }
  if (version !== rec.version) return { res: versionConflict(c) }
  return { rec }
}

const versionConflict = (c: C) =>
  c.json(
    { error: { code: 'conflict', message: 'ほかの端末で変わりました。読み直してください' } },
    409,
  )

/** 直前の変更だけを戻せるよう、本人・変更後の版・元の終了時刻をまとめて署名する。 */
function undoProof(
  c: C,
  row: { id: string; version: number; updatedAt: number },
  originalEnd: number,
) {
  return hashToken(
    c.env.SESSION_PEPPER,
    JSON.stringify(['car-undo', c.get('user').id, row.id, row.version, row.updatedAt, originalEnd]),
  )
}

/** 予約中の車を返却・延長する。予定や繰り返しの規則はそのまま、この回の終了だけ変える。 */
car.post('/:id/adjust', async (c) => {
  const me = c.get('me')
  if (me.role === 'child') return forbidden(c, '車の予約は大人だけができます')
  const id = c.req.param('id')
  const userId = c.get('user').id
  const row = await findCar(c, id)
  if (!row) return notFound(c)
  if (row.userId !== userId) return forbidden(c, '予約した本人だけが変えられます')
  const body = await c.req.json().catch(() => null)
  if (!Number.isInteger(body?.version)) return bad(c, '版を付けてください')
  if (body.version !== row.version) return versionConflict(c)
  const times = carTimes({ startAt: row.startAt, endAt: body.endAt })
  if (!times || times.endAt === row.endAt) return bad(c, '車を使う時間を確かめてください')
  const { startAt, endAt } = times
  const now = nowSec()
  const today = now - ((now + 9 * 3600) % DAY)
  if (body.action === 'return') {
    // 終了済みの予約も、当日中だけ実際の返却時刻に直せる。
    if (row.endAt < today || endAt < today || endAt > now) {
      return bad(c, '今日の今までの時刻を選んでください')
    }
  } else if (body.action === 'extend') {
    if (startAt > now || row.endAt <= now || endAt < row.endAt) {
      return bad(c, '予約中の車だけ延長できます')
    }
  } else if (body.action === 'undo') {
    const bytes = new TextEncoder()
    const proof = bytes.encode(await undoProof(c, row, endAt))
    const token = bytes.encode(typeof body.undoToken === 'string' ? body.undoToken : '')
    if (
      now - row.updatedAt >= 60 ||
      token.length !== proof.length ||
      !timingSafeEqual(token, proof)
    ) {
      return bad(c, 'この変更はもう元に戻せません')
    }
  } else {
    return bad(c, '操作を選んでください')
  }
  const db = c.env.DB
  if (endAt > row.endAt && (await blockedByRules(db, me.familyId, row.endAt, endAt))) {
    return ruleConflict(c)
  }

  // 古い編集画面から車が元に戻らないよう、紐づく予定は版だけ進める。
  // 同じ取引で車の行を変える前に同一条件を使う。競合時はどちらも更新しない。
  const guard = `id = ? AND family_id = ? AND user_id = ? AND version = ? AND status = 'active'
    AND ${NO_OVERLAP}`
  const args = [id, me.familyId, userId, row.version, me.familyId, id, endAt, startAt]
  const statements: D1PreparedStatement[] = []
  if (row.eventId) {
    statements.push(
      db
        .prepare(
          `UPDATE events SET version = version + 1
          WHERE id = ? AND owner_user_id = ? AND deleted_at IS NULL
            AND EXISTS (SELECT 1 FROM car_reservations WHERE ${guard})`,
        )
        .bind(row.eventId, userId, ...args),
    )
  }
  statements.push(
    db
      .prepare(
        `UPDATE car_reservations SET end_at = ?, version = version + 1, updated_at = ?
        WHERE ${guard}`,
      )
      .bind(endAt, now, ...args),
  )
  const after = { ...row, endAt, version: row.version + 1, updatedAt: now }
  const undoToken = body.action === 'undo' ? undefined : await undoProof(c, after, row.endAt)
  const results = await db.batch(statements)
  if (!results.at(-1)?.meta.changes) {
    const current = await findCar(c, id)
    if (!current) return notFound(c)
    return current.version === row.version ? carConflict(c, startAt, endAt, id) : versionConflict(c)
  }
  return c.json({ reservation: projectCarFor(userId, after), undoToken })
})

car.patch('/:id', async (c) => {
  const id = c.req.param('id')
  const body = await c.req.json().catch(() => null)
  const own = await ownStandalone(c, id, body?.version)
  if (own.res) return own.res
  const t = carTimes(body)
  if (!t) return bad(c, '車を使う時間を確かめてください')
  const me = c.get('me')
  if (await blockedByRules(c.env.DB, me.familyId, t.startAt, t.endAt)) return ruleConflict(c)
  // 自分の行を除いた重なり・本人・版を、同じ1文の条件に入れる（先に消してから取り直さない）
  const r = await c.env.DB.prepare(
    `UPDATE car_reservations SET start_at = ?, end_at = ?, version = version + 1, updated_at = ?
      WHERE id = ? AND user_id = ? AND version = ? AND status = 'active' AND ${NO_OVERLAP}`,
  )
    .bind(
      t.startAt,
      t.endAt,
      nowSec(),
      id,
      c.get('user').id,
      own.rec.version,
      me.familyId,
      id,
      t.endAt,
      t.startAt,
    )
    .run()
  if (!r.meta.changes) {
    const cur = await findCar(c, id)
    if (!cur) return notFound(c)
    return cur.version !== own.rec.version
      ? versionConflict(c)
      : carConflict(c, t.startAt, t.endAt, id)
  }
  const rec = await findCar(c, id)
  return c.json({ reservation: rec && projectCarFor(c.get('user').id, rec) })
})

car.delete('/:id', async (c) => {
  const id = c.req.param('id')
  const own = await ownStandalone(c, id, Number(c.req.query('version')))
  if (own.res) return own.res
  const r = await c.env.DB.prepare(
    `UPDATE car_reservations SET status = 'cancelled', version = version + 1, updated_at = ?
      WHERE id = ? AND user_id = ? AND version = ? AND status = 'active'`,
  )
    .bind(nowSec(), id, c.get('user').id, own.rec.version)
    .run()
  if (!r.meta.changes) return versionConflict(c)
  return c.json({ ok: true })
})
