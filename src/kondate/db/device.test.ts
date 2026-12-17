import Dexie from 'dexie'

import { readJson, writeJson } from '@/kondate/lib/storage'
import {
  confirmScope,
  getScope,
  OFFLINE_LIMIT_MS,
  offlineScope,
  type Scope,
  setScope,
  wipeKondateDevice,
} from '@/kondate/scope'
import { route } from '@/test/route'
import { db, openKondateDb } from './index'
import { addItem, rememberItemName, useUsedItemNames } from './shopping'
import { syncOutbox } from './sync'

/*
 * こんだての端末の控え（K-3。docs/plans/kondate-merge.md の 4.8・4.13）
 * - 利用者・所属・家族ごとに分けた名前で持つ
 * - 送信待ちに作った時の所属を付け、送る前に /api/me で所属を確かめ直す。違えば送らずに消す
 * - 所属が変わった・ログアウトでは、控えをすべて消す
 * - 圏外で開けるのは、最後の確認から7日の内だけ
 */

const A: Scope = { userId: 'u1', memberId: 'm1', familyId: 'f1' }
const B: Scope = { userId: 'u1', memberId: 'm9', familyId: 'f9' }

function open(s: Scope) {
  setScope(s)
  return openKondateDb(s)
}

/** 足した直後の同期（待たずに走る）が終わるのを待つ */
const settle = () => new Promise((r) => setTimeout(r, 30))

const meOf = (s: Scope | null) => ({
  user: { id: s?.userId ?? 'u1' },
  member: s ? { id: s.memberId, family: { id: s.familyId } } : null,
})

beforeEach(async () => {
  await wipeKondateDevice()
  localStorage.clear()
})
afterEach(() => vi.unstubAllGlobals())

describe('こんだての端末の控え', () => {
  it('家族ごとに別の DB・別の鍵になり、送信待ちには所属が付く', async () => {
    open(A)
    writeJson('cursor', 5)
    await addItem({ name: '牛乳', quantity: 1, unit: '本', section: 'dairy' })
    const [op] = await db.outbox.toArray()
    expect(op?.scope).toEqual({ memberId: 'm1', familyId: 'f1' })

    open(B)
    expect(await db.shoppingItems.count()).toBe(0)
    expect(readJson('cursor')).toBeNull()
  })

  it('送る前の /api/me で所属が変わっていたら、送らずに控えをすべて消す', async () => {
    await confirmScope(A)
    open(A)
    const calls = route({
      'GET /api/me': () => Response.json(meOf(B)),
    })
    await addItem({ name: '牛乳', quantity: 1, unit: '本', section: 'dairy' })
    await settle()
    expect(calls.map((c) => c.key)).toEqual(['GET /api/me'])
    expect(getScope()).toBeNull()
    const names = await Dexie.getDatabaseNames()
    expect(names.filter((n) => n.startsWith('ouchi-kondate:'))).toEqual([])
  })

  it('家族から外れていたら（403 no_family）も消す', async () => {
    await confirmScope(A)
    open(A)
    route({
      'GET /api/me': () => Response.json(meOf(A)),
      'POST /api/kondate/shopping/ops': () =>
        Response.json({ error: { code: 'no_family' } }, { status: 403 }),
    })
    await addItem({ name: '牛乳', quantity: 1, unit: '本', section: 'dairy' })
    await settle()
    expect(getScope()).toBeNull()
  })

  it('同じ所属なら送り、断られた送信待ち（別の所属の物）は送り直さずに捨てる', async () => {
    await confirmScope(A)
    open(A)
    const calls = route({
      'GET /api/me': () => Response.json(meOf(A)),
      'POST /api/kondate/shopping/ops': (init) => {
        const { ops } = JSON.parse(String(init?.body)) as { ops: { opId: string }[] }
        return Response.json({
          acceptedOpIds: [],
          rejectedOpIds: ops.map((o) => o.opId),
          items: [],
        })
      },
      'GET /api/kondate/shopping/changes': () =>
        Response.json({ items: [], cursor: 0, more: false }),
    })
    await addItem({ name: '牛乳', quantity: 1, unit: '本', section: 'dairy' })
    await settle()
    await syncOutbox()
    expect(calls.map((c) => c.key)).toContain('POST /api/kondate/shopping/ops')
    expect(await db.outbox.count()).toBe(0)
  })

  it('品名の履歴は端末に保存しない（メモリの中だけ）', async () => {
    open(A)
    rememberItemName('卵', 'dairy')
    const keys = Object.keys(localStorage)
    expect(keys.some((k) => k.includes('history'))).toBe(false)
    expect(typeof useUsedItemNames).toBe('function')
  })

  it('圏外で開けるのは、最後に所属を確かめてから7日の内だけ', async () => {
    const t = 1_700_000_000_000
    await confirmScope(A, t)
    expect(offlineScope(t + OFFLINE_LIMIT_MS - 1)).toMatchObject(A)
    expect(offlineScope(t + OFFLINE_LIMIT_MS + 1)).toBeNull()
  })

  it('家族に入っていない・前と違う所属が確かめられたら、前の控えを消す', async () => {
    await confirmScope(A)
    open(A)
    await addItem({ name: '牛乳', quantity: 1, unit: '本', section: 'dairy' })
    await confirmScope(B)
    expect(getScope()).toBeNull()
    expect(offlineScope()).toMatchObject(B)
    const names = await Dexie.getDatabaseNames()
    expect(names.filter((n) => n.startsWith('ouchi-kondate:'))).toEqual([])
  })
})
