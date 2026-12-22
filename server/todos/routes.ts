import { type Context, Hono } from 'hono'

import { requireMember, requireUser } from '../auth/require'
import type { AppEnv } from '../env'
import { nowSec } from '../lib/crypto'
import { minuteAt } from '../lib/time'
import { text } from '../lib/validate'
import {
  isPeriodKey,
  periodKey,
  projectTodoFor,
  type Repeat,
  type TodoKind,
  type TodoRecord,
  type TodoView,
} from './share'

/*
 * Todo の API（PR 3-1、architecture.md の 3.5・4章・5章）。
 * - 読み取りは必ず projectTodoFor を通す。SQL でも、ほかの人の個人用は読まない（二重の守り）
 * - 見えない Todo と無い Todo は同じ 404
 * - 家族共通・担当者指定は家族の大人が変え・完了できる。個人用は本人だけ。種類を変えられるのは作った本人だけ
 * - 変更・削除は版（version）が合うときだけ（409）
 * - 完了は (todo_id, 回) の主キーで1回だけ。夫婦が同時に押しても1行
 */
export const todos = new Hono<AppEnv>()
todos.use('*', requireUser, requireMember)
todos.use('*', async (c, next) => {
  c.header('Cache-Control', 'no-store')
  const viewer = c.req.header('X-Todo-Viewer')
  const { memberId, familyId } = c.get('me')
  if (viewer !== undefined && viewer !== JSON.stringify([c.get('user').id, memberId, familyId])) {
    return c.json(
      { error: { code: 'scope_changed', message: 'ログイン状態を確認してください。' } },
      403,
    )
  }
  await next()
})

type C = Context<AppEnv>
const bad = (c: C, message: string) => c.json({ error: { code: 'bad_request', message } }, 400)
const notFound = (c: C) => c.json({ error: { code: 'not_found', message: '見つかりません' } }, 404)
const forbidden = (c: C, message: string) => c.json({ error: { code: 'forbidden', message } }, 403)
const conflict = (c: C, todo: TodoView | null) =>
  c.json(
    { error: { code: 'conflict', message: 'ほかの端末で変わりました。読み直してください' }, todo },
    409,
  )

const KINDS: readonly TodoKind[] = ['shared', 'personal', 'assigned']
const REPEATS: readonly Repeat[] = ['daily', 'weekly', 'monthly']
const MAX_ITEMS = 30

const SELECT = `
  SELECT t.id, t.kind, t.owner_user_id AS ownerUserId, om.id AS ownerMemberId,
         t.assignee_member_id AS assigneeMemberId, t.title, t.memo, t.priority, t.due_at AS dueAt,
         t.repeat, t.show_on_calendar AS showOnCalendar, t.version,
         ev.id AS evId, ev.title AS evTitle, ev.owner_user_id AS evOwner, ev.visibility AS evVis
    FROM todos t
    LEFT JOIN events ev ON ev.id = t.event_id AND ev.family_id = t.family_id AND ev.deleted_at IS NULL
    LEFT JOIN members om ON om.user_id = t.owner_user_id AND om.family_id = t.family_id
                        AND om.deleted_at IS NULL
   WHERE t.family_id = ? AND t.deleted_at IS NULL
     AND NOT (t.kind = 'personal' AND t.owner_user_id != ?)`

type Row = Omit<TodoRecord, 'showOnCalendar' | 'items' | 'done' | 'occurrenceKey' | 'event'> & {
  showOnCalendar: number
  evId: string | null
  evTitle: string | null
  evOwner: string | null
  evVis: string | null
}

/** 見える Todo を読み、サブタスクと今の回の完了を付ける */
async function load(c: C, extra = '', args: unknown[] = []): Promise<TodoRecord[]> {
  const db = c.env.DB
  const now = nowSec()
  const rows = (
    await db
      .prepare(`${SELECT} ${extra}`)
      .bind(c.get('me').familyId, c.get('user').id, ...args)
      .all<Row>()
  ).results
  if (rows.length === 0) return []
  const ids = rows.map((r) => r.id)
  const marks = ids.map(() => '?').join(',')
  const [items, done] = await Promise.all([
    db
      .prepare(
        `SELECT id, todo_id AS todoId, title, done FROM todo_items
          WHERE todo_id IN (${marks}) ORDER BY position`,
      )
      .bind(...ids)
      .all<{ id: string; todoId: string; title: string; done: number }>(),
    db
      .prepare(
        `SELECT x.todo_id AS todoId, x.occurrence_key AS k, x.completed_at AS at, m.id AS by
           FROM todo_completions x
           LEFT JOIN members m ON m.user_id = x.completed_by_user_id AND m.family_id = ?
                              AND m.deleted_at IS NULL
          WHERE x.todo_id IN (${marks}) AND x.undone_at IS NULL`,
      )
      .bind(c.get('me').familyId, ...ids)
      .all<{ todoId: string; k: string; at: number; by: string | null }>(),
  ])
  return rows.map(({ evId, evTitle, evOwner, evVis, ...r }) => {
    const key = periodKey(r.repeat, now)
    const d = done.results.find((x) => x.todoId === r.id && x.k === key)
    return {
      ...r,
      showOnCalendar: Boolean(r.showOnCalendar),
      items: items.results
        .filter((i) => i.todoId === r.id)
        .map((i) => ({ id: i.id, title: i.title, done: Boolean(i.done) })),
      done: d ? { by: d.by, at: d.at } : null,
      occurrenceKey: key,
      event:
        evId && evTitle !== null && evOwner && evVis
          ? { id: evId, title: evTitle, ownerUserId: evOwner, visibility: evVis }
          : null,
    }
  })
}

async function findVisible(c: C, id: string) {
  const [t] = await load(c, 'AND t.id = ?', [id])
  return t ?? null
}

const view = (c: C, t: TodoRecord) => projectTodoFor(c.get('user').id, t)

/** 変えられる人か（個人用は本人だけ。家族共通・担当者指定は家族の大人） */
function canEdit(c: C, t: TodoRecord) {
  if (t.kind === 'personal') return t.ownerUserId === c.get('user').id
  return c.get('me').role !== 'child'
}

todos.get('/', async (c) => {
  const list = (await load(c, 'ORDER BY t.due_at IS NULL, t.due_at, t.priority DESC, t.created_at'))
    .map((t) => view(c, t))
    .filter((v) => v)
  return c.json({ todos: list })
})

/**
 * 家族の要約（ホームなどで使う件数）。個人用は、見る人に合わせて除いてから数える（4.2 の5）
 */
todos.get('/summary', async (c) => {
  const now = nowSec()
  const list = (await load(c)).map((t) => view(c, t)).filter((v): v is TodoView => Boolean(v))
  const open = list.filter((t) => !t.done)
  return c.json({
    open: open.length,
    overdue: open.filter((t) => t.dueAt !== null && t.dueAt < now).length,
  })
})

/** 完了の履歴。名前（件名）と日付で探せる。個人用は本人の物だけ */
todos.get('/history', async (c) => {
  const q = (c.req.query('q') ?? '').trim().slice(0, 50)
  const from = Number(c.req.query('from') ?? 0)
  const to = Number(c.req.query('to') ?? 4_102_444_800)
  if (!Number.isInteger(from) || !Number.isInteger(to) || from >= to) {
    return bad(c, '期間を確かめてください')
  }
  const like = `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`
  const rows = await c.env.DB.prepare(
    `SELECT t.id AS todoId, t.title, t.kind, x.occurrence_key AS occurrenceKey,
            x.completed_at AS completedAt, m.id AS completedBy
       FROM todo_completions x
       JOIN todos t ON t.id = x.todo_id AND t.family_id = ?
       LEFT JOIN members m ON m.user_id = x.completed_by_user_id AND m.family_id = t.family_id
                          AND m.deleted_at IS NULL
      WHERE x.undone_at IS NULL AND t.deleted_at IS NULL
        AND NOT (t.kind = 'personal' AND t.owner_user_id != ?)
        AND t.title LIKE ? ESCAPE '\\' AND x.completed_at >= ? AND x.completed_at < ?
      ORDER BY x.completed_at DESC LIMIT 100`,
  )
    .bind(c.get('me').familyId, c.get('user').id, like, from, to)
    .all()
  return c.json({ history: rows.results })
})

todos.get('/:id', async (c) => {
  const t = await findVisible(c, c.req.param('id'))
  const v = t && view(c, t)
  return v ? c.json({ todo: v }) : notFound(c)
})

type Fields = {
  kind: TodoKind
  title: string
  memo: string | null
  priority: number
  dueAt: number | null
  repeat: Repeat | null
  assigneeMemberId: string | null
  showOnCalendar: boolean
  items: { id?: string; title: string; done: boolean }[] | undefined
  eventId: string | null
}

/** 入力を確かめる。base があれば、来なかった項目は base の値（PATCH） */
async function readFields(
  c: C,
  body: Record<string, unknown>,
  base?: TodoRecord,
): Promise<Fields | string> {
  const has = (k: string) => base === undefined || k in body
  const kind = has('kind') ? KINDS.find((k) => k === body.kind) : base?.kind
  if (!kind) return '種類を選んでください'
  const title = has('title') ? text(body.title, 100) : base?.title
  if (!title) return '件名を1〜100文字で入れてください'
  let memo = base?.memo ?? null
  if (has('memo')) {
    if (body.memo === null || body.memo === undefined || body.memo === '') memo = null
    else {
      const m = text(body.memo, 1000)
      if (!m) return 'メモは1000文字までです'
      memo = m
    }
  }
  const priority = has('priority') ? (body.priority ?? 1) : base?.priority
  if (typeof priority !== 'number' || !Number.isInteger(priority) || priority < 0 || priority > 3) {
    return '優先度を選んでください'
  }
  let dueAt = base?.dueAt ?? null
  if (has('dueAt')) {
    dueAt = body.dueAt === null || body.dueAt === undefined ? null : minuteAt(body.dueAt)
    if (body.dueAt !== null && body.dueAt !== undefined && dueAt === null) {
      return '期限を確かめてください'
    }
  }
  let repeat = base?.repeat ?? null
  if (has('repeat')) {
    repeat =
      body.repeat === null || body.repeat === undefined
        ? null
        : (REPEATS.find((r) => r === body.repeat) ?? null)
    if (body.repeat && !repeat) return '繰り返しを選び直してください'
  }
  let assigneeMemberId: string | null = null
  if (kind === 'assigned') {
    const a = has('assigneeMemberId') ? body.assigneeMemberId : base?.assigneeMemberId
    if (typeof a !== 'string') return '担当者を選んでください'
    const m = await c.env.DB.prepare(
      'SELECT id FROM members WHERE id = ? AND family_id = ? AND deleted_at IS NULL',
    )
      .bind(a, c.get('me').familyId)
      .first()
    if (!m) return '担当者を選んでください'
    assigneeMemberId = a
  }
  const showOnCalendar = has('showOnCalendar')
    ? body.showOnCalendar === true
    : (base?.showOnCalendar ?? false)
  let items: Fields['items']
  if ('items' in body) {
    const raw = body.items
    if (!Array.isArray(raw) || raw.length > MAX_ITEMS) return 'サブタスクを確かめてください'
    items = []
    for (const i of raw) {
      const t = text(i?.title, 100)
      if (!t) return 'サブタスクは1〜100文字です'
      items.push({
        id: typeof i.id === 'string' ? i.id : undefined,
        title: t,
        done: i.done === true,
      })
    }
  }
  // 予定への紐づけ：自分に内容まで見える予定だけ（見えない予定と無い予定は同じ断り方）
  let eventId = base?.event?.id ?? null
  if (has('eventId')) {
    if (body.eventId === null || body.eventId === undefined || body.eventId === '') eventId = null
    else {
      const ev =
        typeof body.eventId === 'string'
          ? await c.env.DB.prepare(
              `SELECT id FROM events WHERE id = ? AND family_id = ? AND deleted_at IS NULL
                  AND (owner_user_id = ? OR visibility = 'full')`,
            )
              .bind(body.eventId, c.get('me').familyId, c.get('user').id)
              .first()
          : null
      if (!ev) return '紐づける予定を選び直してください'
      eventId = body.eventId as string
    }
  }
  return {
    kind,
    title,
    memo,
    priority,
    dueAt,
    repeat,
    assigneeMemberId,
    showOnCalendar,
    items,
    eventId,
  }
}

function itemStatements(c: C, todoId: string, items: Fields['items'], guard: string, g: unknown[]) {
  if (!items) return []
  const db = c.env.DB
  const now = nowSec()
  return [
    db.prepare(`DELETE FROM todo_items WHERE todo_id = ? AND ${guard}`).bind(todoId, ...g),
    ...items.map((it, i) =>
      db
        .prepare(
          `INSERT INTO todo_items (id, todo_id, title, position, done, created_at, updated_at)
           SELECT ?, ?, ?, ?, ?, ?, ? WHERE ${guard}`,
        )
        .bind(crypto.randomUUID(), todoId, it.title, i, it.done ? 1 : 0, now, now, ...g),
    ),
  ]
}

todos.post('/', async (c) => {
  const body = await c.req.json().catch(() => null)
  if (!body || typeof body !== 'object') return bad(c, '入力を確かめてください')
  const f = await readFields(c, body)
  if (typeof f === 'string') return bad(c, f)
  const id = crypto.randomUUID()
  const now = nowSec()
  const db = c.env.DB
  await db.batch([
    db
      .prepare(
        `INSERT INTO todos (id, family_id, kind, owner_user_id, assignee_member_id, title, memo, priority,
                            due_at, repeat, show_on_calendar, event_id, version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      )
      .bind(
        id,
        c.get('me').familyId,
        f.kind,
        c.get('user').id,
        f.assigneeMemberId,
        f.title,
        f.memo,
        f.priority,
        f.dueAt,
        f.repeat,
        f.showOnCalendar ? 1 : 0,
        f.eventId,
        now,
        now,
      ),
    ...itemStatements(c, id, f.items, 'EXISTS (SELECT 1 FROM todos WHERE id = ?)', [id]),
  ])
  const t = await findVisible(c, id)
  return c.json({ todo: t && view(c, t) }, 201)
})

/** 変えられる Todo を読み、版を確かめる */
async function editable(c: C, id: string, version: unknown) {
  const t = await findVisible(c, id)
  if (!t) return { res: notFound(c) }
  if (!canEdit(c, t)) return { res: forbidden(c, 'この Todo は変えられません') }
  if (!Number.isInteger(version)) return { res: bad(c, '版を付けてください') }
  if (version !== t.version) return { res: conflict(c, view(c, t)) }
  return { t }
}

todos.patch('/:id', async (c) => {
  const id = c.req.param('id')
  const body = await c.req.json().catch(() => null)
  if (!body || typeof body !== 'object') return bad(c, '入力を確かめてください')
  const e = await editable(c, id, body.version)
  if (e.res) return e.res
  const t = e.t
  const f = await readFields(c, body, t)
  if (typeof f === 'string') return bad(c, f)
  // 種類を変えられるのは作った本人だけ（家族共通を、ほかの人の個人用にして隠さない）
  if (f.kind !== t.kind && t.ownerUserId !== c.get('user').id) {
    return forbidden(c, '種類を変えられるのは、作った人だけです')
  }
  const db = c.env.DB
  const guard = 'EXISTS (SELECT 1 FROM todos WHERE id = ? AND version = ? AND deleted_at IS NULL)'
  const g = [id, t.version]
  const results = await db.batch([
    ...itemStatements(c, id, f.items, guard, g),
    db
      .prepare(
        `UPDATE todos SET kind = ?, assignee_member_id = ?, title = ?, memo = ?, priority = ?, due_at = ?,
                repeat = ?, show_on_calendar = ?, event_id = ?, version = version + 1, updated_at = ?
          WHERE id = ? AND version = ? AND deleted_at IS NULL`,
      )
      .bind(
        f.kind,
        f.assigneeMemberId,
        f.title,
        f.memo,
        f.priority,
        f.dueAt,
        f.repeat,
        f.showOnCalendar ? 1 : 0,
        f.eventId,
        nowSec(),
        id,
        t.version,
      ),
  ])
  if (!results[results.length - 1]?.meta.changes) {
    const cur = await findVisible(c, id)
    return cur ? conflict(c, view(c, cur)) : notFound(c)
  }
  const after = await findVisible(c, id)
  return c.json({ todo: after && view(c, after) })
})

todos.delete('/:id', async (c) => {
  const id = c.req.param('id')
  const e = await editable(c, id, Number(c.req.query('version')))
  if (e.res) return e.res
  const now = nowSec()
  const r = await c.env.DB.prepare(
    `UPDATE todos SET deleted_at = ?, updated_at = ?, version = version + 1
      WHERE id = ? AND version = ? AND deleted_at IS NULL`,
  )
    .bind(now, now, id, e.t.version)
    .run()
  if (!r.meta.changes) return conflict(c, null)
  return c.json({ ok: true })
})

/**
 * サブタスクの完了だけを切り替える（版は見ない。チェックは軽く押せるように）。
 * ただし親の版は進める（古い items を持つ PATCH が、保存済みのチェックを戻さないように）
 */
todos.post('/:id/items/:itemId', async (c) => {
  const id = c.req.param('id')
  const t = await findVisible(c, id)
  if (!t) return notFound(c)
  if (!canEdit(c, t)) return forbidden(c, 'この Todo は変えられません')
  const body = await c.req.json().catch(() => null)
  const db = c.env.DB
  const itemId = c.req.param('itemId')
  const now = nowSec()
  const [bump, upd] = await db.batch([
    db
      .prepare(
        `UPDATE todos SET version = version + 1, updated_at = ?
          WHERE id = ? AND deleted_at IS NULL
            AND EXISTS (SELECT 1 FROM todo_items WHERE id = ? AND todo_id = ?)`,
      )
      .bind(now, id, itemId, id),
    db
      .prepare('UPDATE todo_items SET done = ?, updated_at = ? WHERE id = ? AND todo_id = ?')
      .bind(body?.done === true ? 1 : 0, now, itemId, id),
  ])
  return bump?.meta.changes && upd?.meta.changes ? c.json({ ok: true }) : notFound(c)
})

/**
 * 完了。回（key）を省くと今の回。夫婦が同時に押しても、(todo_id, 回) の主キーで1行だけ。
 * 取り消した回をもう一度完了したときだけ、行を書き直す
 */
todos.post('/:id/complete', async (c) => {
  const id = c.req.param('id')
  const t = await findVisible(c, id)
  if (!t) return notFound(c)
  if (!canEdit(c, t)) return forbidden(c, 'この Todo は完了にできません')
  const body = await c.req.json().catch(() => ({}))
  const key = body?.key ?? t.occurrenceKey
  if (!isPeriodKey(key) || (t.repeat === null) !== (key === 'once')) {
    return bad(c, '回を確かめてください')
  }
  const completedAt = nowSec()
  const r = await c.env.DB.prepare(
    `INSERT INTO todo_completions (todo_id, occurrence_key, completed_by_user_id, completed_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT (todo_id, occurrence_key) DO UPDATE SET
       completed_by_user_id = excluded.completed_by_user_id, completed_at = excluded.completed_at,
       undone_at = NULL
     WHERE todo_completions.undone_at IS NOT NULL`,
  )
    .bind(id, key, c.get('user').id, completedAt)
    .run()
  if (!r.meta.changes) return c.json({ ok: true, already: true })
  return c.json({ ok: true, already: false, completedAt, completedBy: c.get('me').memberId })
})

/** 完了の取り消し */
todos.post('/:id/undo', async (c) => {
  const id = c.req.param('id')
  const t = await findVisible(c, id)
  if (!t) return notFound(c)
  if (!canEdit(c, t)) return forbidden(c, 'この Todo は変えられません')
  const body = await c.req.json().catch(() => ({}))
  const key = body?.key ?? t.occurrenceKey
  if (!isPeriodKey(key)) return bad(c, '回を確かめてください')
  // 新しい一覧・履歴は表示した完了の時刻と人も送る。ホームと旧版は従来のキーのみ。
  // 別の人が完了し直した場合や、繰り返しの回が進んだ場合に古い操作を通さない。
  const checked = body?.completedAt !== undefined
  if (
    checked &&
    (key !== t.occurrenceKey ||
      !t.done ||
      t.done.at !== body.completedAt ||
      t.done.by !== body.completedBy)
  ) {
    return conflict(c, null)
  }
  const result = await c.env.DB.prepare(
    `UPDATE todo_completions SET undone_at = ?
      WHERE todo_id = ? AND occurrence_key = ? AND undone_at IS NULL
        AND (? = 0 OR (completed_at = ? AND
          (SELECT id FROM members WHERE family_id = ? AND user_id = todo_completions.completed_by_user_id AND deleted_at IS NULL) IS ?
          AND EXISTS (SELECT 1 FROM todos WHERE id = ? AND version = ? AND deleted_at IS NULL)))`,
  )
    .bind(
      nowSec(),
      id,
      key,
      checked ? 1 : 0,
      t.done?.at ?? null,
      c.get('me').familyId,
      t.done?.by ?? null,
      id,
      t.version,
    )
    .run()
  if (checked && !result.meta.changes) return conflict(c, null)
  return c.json({ ok: true })
})
