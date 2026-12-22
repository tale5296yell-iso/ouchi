import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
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

  it('手動追加の売り場は店内を回る順に11分類から選べる', async () => {
    const user = userEvent.setup()
    openPage()
    await user.click(await button('品目を追加'))
    const select = screen.getByRole('combobox', { name: '売り場' })
    const options = within(select).getAllByRole('option')
    expect(options.map((option) => option.textContent.replace(/^\S+\s+/, ''))).toEqual([
      '野菜・果物',
      '肉・魚',
      '冷蔵',
      'パン・シリアル',
      '冷凍食品・アイス',
      'お米・麺・粉もの',
      '調味料・レトルト・乾物',
      'お菓子・おつまみ',
      '飲料・お酒',
      '日用品・消耗品',
      '子ども・ヘルスケア・雑貨',
    ])
  })

  it('来週用の同じ売り場で手動・毎週だけを編集でき、売り場を直すと品目が移る', async () => {
    setScope(person)
    openKondateDb(person)
    await addNextItem({ name: 'いちご', quantity: 1, unit: '袋', section: 'produce' }, true)
    await addNextItem({ name: 'みかん', quantity: 1, unit: '個', section: 'produce' })
    const user = userEvent.setup()
    openPage()
    const produce = within(await screen.findByRole('region', { name: '野菜・果物' }))
    expect(produce.getByRole('checkbox', { name: /きゅうり/ })).not.toBeChecked()
    expect(produce.queryByRole('button', { name: 'きゅうりのメニュー' })).not.toBeInTheDocument()
    expect(produce.getByRole('button', { name: 'みかんのメニュー' })).toBeEnabled()
    await user.click(produce.getByRole('button', { name: 'いちごのメニュー' }))
    await user.click(await screen.findByRole('menuitem', { name: '編集' }))
    await user.selectOptions(
      screen.getByRole('combobox', { name: '売り場' }),
      screen.getByRole('option', { name: /冷凍食品・アイス/ }),
    )
    await user.click(await button('保存'))
    const frozen = within(await screen.findByRole('region', { name: '冷凍食品・アイス' }))
    expect(frozen.getByRole('checkbox', { name: /いちご.*毎週/ })).not.toBeChecked()
    expect(produce.queryByRole('checkbox', { name: /いちご/ })).not.toBeInTheDocument()
  })

  it('旧版の控えで数量だけ直すとき、画面が推測した売り場を手選択として送らない', async () => {
    setScope(person)
    openKondateDb(person)
    await addNextItem({ name: '牛乳', quantity: 1, unit: '本', section: 'pantry' })
    const user = userEvent.setup()
    openPage()
    await user.click(await button('牛乳のメニュー'))
    await user.click(await screen.findByRole('menuitem', { name: '編集' }))
    expect(screen.getByRole('combobox', { name: '売り場' })).toHaveValue('chilled')
    const quantity = screen.getByLabelText('数量（任意）')
    await user.clear(quantity)
    await user.type(quantity, '3')
    await user.click(await button('保存'))
    await screen.findByText('3 本')
    const update = (await db.outbox.toArray()).find((op) => op.kind === 'update')
    expect(update?.payload).toMatchObject({ quantity: 3 })
    expect(update?.payload).not.toHaveProperty('section')
  })

  it('今週分の購入済みは売り場ごとに畳み、来週用には手動追加のチェックだけを引き継ぐ', async () => {
    setScope(person)
    openKondateDb(person)
    await addNextItem({ name: 'バナナ', quantity: 1, unit: '本', section: 'produce' }, true)
    await addNextItem({ name: 'りんご', quantity: 1, unit: '個', section: 'produce' })
    const user = userEvent.setup()
    const first = openPage()
    await user.click(await button('今週分を見る'))
    const produce = within(screen.getByRole('region', { name: '野菜・果物' }))
    await user.click(produce.getByRole('checkbox', { name: /バナナ.*毎週/ }))
    await user.click(produce.getByRole('checkbox', { name: /りんご.*手動追加/ }))
    await user.click(produce.getByRole('checkbox', { name: /トマト/ }))
    await progress(/3 \/ 3 品/)
    // チェック直後だけ行が残るため、画面を開き直して保存された状態を確認する。
    first.unmount()
    openPage()
    await progress(/1 \/ 3 品/)
    expect(await item(/バナナ/)).not.toBeChecked()
    await user.click(await button('購入済み（1）'))
    expect(await item(/りんご/)).toBeChecked()
    await user.click(await button('今週分を見る'))
    await progress(/3 \/ 3 品/)
    const current = within(screen.getByRole('region', { name: '野菜・果物' }))
    expect(current.queryByRole('checkbox')).not.toBeInTheDocument()
    await user.click(current.getByRole('button', { name: '購入済み（3）' }))
    expect(current.getAllByRole('checkbox', { checked: true })).toHaveLength(3)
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
