import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { db, openKondateDb } from '@/kondate/db'
import { addNextItem } from '@/kondate/db/nextWeek'
import { type Scope, setScope, wipeKondateDevice } from '@/kondate/scope'
import { ShoppingPage } from './ShoppingPage'

const person: Scope = { userId: 'u1', memberId: 'm1', familyId: 'f1' }
const monday = '2026-12-21'
const next = '2026-12-28'
const afterNext = '2027-01-04'

function meal(date: string, name: string) {
  const recipe = {
    name: `${name}のサラダ`,
    ingredients: [{ name, quantity: 1, unit: '個', section: 'produce' }],
  }
  return {
    date,
    lunch: { date, slot: 'lunch', dishes: [] },
    dinner: { date, slot: 'dinner', dishes: [{ recipe }] },
  }
}

const plans = new Map<string, { days: ReturnType<typeof meal>[] }>()
const errors = new Set<string>()

// 通信は行わず、週の切り替え・レシピ集計・端末の保存は実際の経路を通す。
vi.mock('@/kondate/api', () => ({
  useHousehold: () => ({ data: { members: [], ngFoods: [] } }),
  useWeekPlan: (week: string) => ({
    isError: errors.has(week),
    data: errors.has(week) ? undefined : plans.get(week),
    refetch: vi.fn(),
  }),
}))
vi.mock('@/kondate/db/sync', () => ({ requestSync: vi.fn(), useIsOffline: () => false }))

function openPage(scope = person) {
  setScope(scope)
  openKondateDb(scope)
  return render(
    <MemoryRouter initialEntries={['/shopping?tab=next']}>
      <ShoppingPage />
    </MemoryRouter>,
  )
}

const button = (name: string) => screen.findByRole('button', { name })
const item = (name: RegExp) => screen.findByRole('checkbox', { name })
const progress = (count: RegExp) => screen.findByRole('progressbar', { name: count })

function setDay(date: string) {
  vi.setSystemTime(new Date(`${date}T12:00:00`))
  fireEvent(window, new Event('focus'))
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  setDay(monday)
  errors.clear()
  plans.set(monday, { days: [meal(monday, 'トマト')] })
  plans.set(next, { days: [meal(next, 'きゅうり')] })
  plans.set(afterNext, { days: [meal(afterNext, 'レタス')] })
})

afterEach(async () => {
  cleanup()
  vi.useRealTimers()
  await wipeKondateDevice()
})

describe('買い物の今週分と来週用', () => {
  it('来週用から今週分を開くと、今日から日曜までの材料だけが並ぶ', async () => {
    setDay('2026-12-23')
    plans.set(monday, {
      days: [meal(monday, '玉ねぎ'), meal('2026-12-23', 'トマト'), meal('2026-12-27', '大根')],
    })
    const user = userEvent.setup()
    openPage()
    expect(await item(/きゅうり/)).not.toBeChecked()
    expect(screen.getByRole('region', { name: '今週の買い物' })).toHaveTextContent('あと2品')
    await user.click(await button('今週分を見る'))
    expect(await item(/トマト/)).not.toBeChecked()
    expect(await item(/大根/)).not.toBeChecked()
    expect(screen.queryByRole('checkbox', { name: /玉ねぎ|きゅうり/ })).not.toBeInTheDocument()
    await user.click(await button('来週用に戻る'))
    expect(await item(/きゅうり/)).not.toBeChecked()
  })

  it('見送りは確認後だけ本人の端末に残り、再表示しても購入記録を作らない', async () => {
    const user = userEvent.setup()
    const first = openPage()
    await user.click(await button('今週は見送る'))
    expect(screen.getByRole('alertdialog')).toHaveTextContent('家族の画面には影響しません')
    await user.click(await button('やめる'))
    await user.click(await button('今週分を見る'))
    await user.click(await button('今週は見送る'))
    await user.click(await button('今週は見送る'))
    expect(await button('今週分を再表示')).toBeEnabled()
    first.unmount()
    const other = openPage({ userId: 'u2', memberId: 'm2', familyId: 'f1' })
    expect(await button('今週分を見る')).toBeEnabled()
    expect(screen.queryByRole('button', { name: '今週分を再表示' })).not.toBeInTheDocument()
    other.unmount()
    openPage()
    await user.click(await button('今週分を再表示'))
    expect(await item(/トマト/)).not.toBeChecked()
    expect(await db.nextMarks.count()).toBe(0)
    expect(await db.outbox.count()).toBe(0)
  })

  it('今週の買い物を終えても来週には反映せず、今週分を再確認できる', async () => {
    plans.set(next, { days: [meal(next, 'トマト')] })
    const user = userEvent.setup()
    openPage()
    await user.click(await button('今週分を見る'))
    await user.click(await item(/トマト/))
    await progress(/1 \/ 1 品/)
    await user.click(await button('来週用に戻る'))
    await progress(/0 \/ 1 品/)
    expect(await item(/トマト/)).not.toBeChecked()
    expect(screen.queryByRole('region', { name: '今週の買い物' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '今週は見送る' })).not.toBeInTheDocument()
    await user.click(await button('今週分を見る'))
    await progress(/1 \/ 1 品/)
    expect(screen.getByText('全部そろいました')).toBeInTheDocument()
  })

  it('毎週入れる品は週ごとにチェックし、通常の手動追加は両週で共有する', async () => {
    setScope(person)
    openKondateDb(person)
    await addNextItem({ name: '牛乳', quantity: 1, unit: '本', section: 'dairy' }, true)
    await addNextItem({ name: '卵', quantity: 1, unit: 'パック', section: 'dairy' })
    const user = userEvent.setup()
    openPage()
    await user.click(await button('今週分を見る'))
    await user.click(await item(/牛乳/))
    await user.click(await item(/卵/))
    await progress(/2 \/ 3 品/)
    await user.click(await button('来週用に戻る'))
    await progress(/1 \/ 3 品/)
    expect(await item(/牛乳/)).not.toBeChecked()
    expect(await item(/卵/)).toBeChecked()
    await user.click(await button('今週分を見る'))
    await progress(/2 \/ 3 品/)
    expect(await item(/牛乳/)).toBeChecked()
    expect(await item(/卵/)).toBeChecked()
  })

  it('月曜になると見送りが解除され、以前の来週分の購入記録を今週分として引き継ぐ', async () => {
    const user = userEvent.setup()
    openPage()
    await user.click(await item(/きゅうり/))
    await progress(/1 \/ 1 品/)
    await user.click(await button('今週分を見る'))
    await user.click(await button('今週は見送る'))
    await user.click(await button('今週は見送る'))
    await button('今週分を再表示')
    setDay(next)
    expect(await item(/レタス/)).not.toBeChecked()
    await user.click(await button('今週分を見る'))
    await progress(/1 \/ 1 品/)
  })

  it('来週の献立が読めない場合も今週分の買い物を開ける', async () => {
    errors.add(next)
    const user = userEvent.setup()
    openPage()
    expect(await screen.findByRole('status')).toHaveTextContent('来週の献立を読み込めません')
    await user.click(await button('今週分を見る'))
    expect(await item(/トマト/)).not.toBeChecked()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    await user.click(await button('来週用に戻る'))
    expect(await button('今週分を見る')).toBeEnabled()
    expect(screen.queryByRole('checkbox', { name: /トマト/ })).not.toBeInTheDocument()
  })

  it('献立の取得に失敗しても、今週分と来週用の控えを混ぜずに開ける', async () => {
    const user = userEvent.setup()
    const first = openPage()
    await item(/きゅうり/)
    await user.click(await button('今週分を見る'))
    await item(/トマト/)
    first.unmount()
    errors.add(next)
    errors.add(monday)
    openPage()
    expect(await item(/きゅうり/)).not.toBeChecked()
    expect(screen.getByRole('status')).toHaveTextContent('最後に読めた献立')
    await user.click(await button('今週分を見る'))
    expect(await item(/トマト/)).not.toBeChecked()
    expect(screen.queryByRole('checkbox', { name: /きゅうり/ })).not.toBeInTheDocument()
  })
})
