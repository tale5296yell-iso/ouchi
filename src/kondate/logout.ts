import { offlineScope } from '@/kondate/scope'

/*
 * ログアウトの前の確かめ（kondate-merge.md の 4.8）。
 * まだ送っていない買い物の変更があれば、送ってみる。送れなければ、捨ててよいかを聞く。
 * 戻り値が false ならログアウトをやめる。
 */
export async function beforeLogout(ask: (n: number) => boolean): Promise<boolean> {
  const last = offlineScope(Date.now()) ?? null
  if (!last) return true
  const { db, openKondateDb } = await import('@/kondate/db')
  const { setScope, getScope } = await import('@/kondate/scope')
  const { syncOutbox } = await import('@/kondate/db/sync')
  if (!getScope())
    setScope({ userId: last.userId, memberId: last.memberId, familyId: last.familyId })
  openKondateDb(last)
  if ((await db.outbox.count()) === 0) return true
  await syncOutbox()
  const left = await db.outbox.count().catch(() => 0)
  return left === 0 || ask(left)
}
