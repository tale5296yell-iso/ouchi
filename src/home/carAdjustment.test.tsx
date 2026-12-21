import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DAY, startOfDay } from '@/schedule/date'
import { route } from '@/test/route'
import { CarAdjustment, CarReceipt } from './CarAdjustment'
import { pickHero } from './heroPick'

const today = startOfDay({ y: 2026, m: 12, d: 20 })
const now = today + 23 * 3600 + 13 * 60
const car = {
  id: 'c1',
  startAt: today - DAY,
  endAt: today + DAY,
  mine: true,
  reservedBy: 'm1',
  label: '車の予約あり',
}
const mine = { ...car, version: 7 }
const next = {
  ...car,
  id: 'c2',
  mine: false,
  reservedBy: 'm2',
  startAt: car.endAt + 1800,
  endAt: car.endAt + 3600,
}
const adjusted = { ...mine, version: 8, endAt: today + 22 * 3600 }
afterEach(() => vi.unstubAllGlobals())
function setup(
  reservations: (typeof car)[],
  adjust = () => Response.json({ reservation: adjusted, undoToken: 'proof' }),
) {
  const calls = route({
    'GET /api/car': () => Response.json({ reservations }),
    'GET /api/notify/settings': () => Response.json({ settings: [], devices: 0 }),
    'POST /api/car/c1/adjust': adjust,
  })
  const saved = vi.fn()
  const reload = vi.fn()
  const user = userEvent.setup()
  const view = render(
    <CarAdjustment car={car} members={[]} now={now} saved={saved} reload={reload}>
      詳細
    </CarAdjustment>,
  )
  const click = async (name: string) => user.click(await screen.findByRole('button', { name }))
  return { calls, click, saved, reload, view }
}
it('日をまたぐ予約を今日22時に返却し、変更後の版で元に戻せる', async () => {
  const { click, calls, saved, reload, view } = setup([mine])
  expect(screen.getByText('● 利用中')).toBeVisible()
  await click('帰ってきた')
  await click('22:00')
  await click('返却を確定する')
  await waitFor(() => expect(saved).toHaveBeenCalledTimes(1))
  expect(calls.at(-1)?.body).toEqual({ action: 'return', version: 7, endAt: adjusted.endAt })
  expect(
    pickHero({
      car: { kind: 'ok', list: [adjusted] },
      now,
      conflicts: 0,
      allergy: false,
      nameOf: () => '',
    }),
  ).toMatchObject({ away: false, lines: ['このあと', '車の予約は', 'ありません'] })
  view.rerender(<CarReceipt receipt={saved.mock.calls[0][0]} reload={reload} clear={() => {}} />)
  await click('元に戻す')
  expect(calls.at(-1)?.body).toEqual({
    action: 'undo',
    version: 8,
    undoToken: 'proof',
    endAt: car.endAt,
  })
})
it('保存時に次の予約が増えたら警告し、次の開始ちょうどまでに調整できる', async () => {
  const { click, calls } = setup([mine], () =>
    Response.json({ error: { code: 'car_conflict' }, conflicts: [next] }, { status: 409 }),
  )
  await click('延長する')
  await click('＋1時間')
  await click('明日 1:00 まで延長する')
  expect(await screen.findByRole('alert')).toHaveTextContent('家族の予約と重なります')
  expect(screen.getByRole('button', { name: '時間を調整してください' })).toBeDisabled()
  await click('明日 0:30 までに調整する')
  await click('明日 0:30 まで延長する')
  expect(calls.at(-1)?.body).toEqual({ action: 'extend', version: 7, endAt: next.startAt })
})
it('予約時刻が変わっていれば読み直し、上書きしない', async () => {
  const { click, reload, calls } = setup([adjusted])
  await click('読み直す')
  expect(reload).toHaveBeenCalled()
  expect(calls.some((x) => x.key.startsWith('POST'))).toBe(false)
})
