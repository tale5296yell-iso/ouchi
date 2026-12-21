import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { route } from '@/test/route'
import { DAY, startOfDay } from './date'
import { EventForm } from './EventForm'
import type { DetailedEvent } from './types'

const selected = { y: 2026, m: 12, d: 31 }
const S = startOfDay(selected)
const members = [{ id: 'm1', displayName: 'あお', color: '#4078ab', shortLabel: 'あ' }]
const existing: DetailedEvent = {
  id: 'e1',
  title: '体操',
  visibility: 'full',
  mine: true,
  memberIds: ['m1'],
  ownerMemberId: 'm1',
  allDay: false,
  startAt: S + 10 * 3600,
  endAt: S + 11 * 3600,
  location: null,
  memo: null,
  category: null,
  version: 1,
}

function openForm({
  fromHome = false,
  event,
  mode,
  save = () => Response.json({ event: existing }, { status: 201 }),
}: {
  fromHome?: boolean
  event?: DetailedEvent
  mode?: 'event' | 'occurrence' | 'split'
  save?: () => Response
} = {}) {
  const calls = route({
    'GET /api/notify/reminders/e1': () => Response.json({ minutesBefore: null }),
    'POST /api/events': save,
    'PUT /api/notify/reminders/e1': () => Response.json({ minutesBefore: 15 }),
  })
  const onSaved = vi.fn()
  const onCancel = vi.fn()
  render(
    <EventForm
      day={selected}
      fromHome={fromHome}
      event={event}
      mode={mode}
      members={members}
      onSaved={onSaved}
      onCancel={onCancel}
      onDeleted={vi.fn()}
    />,
  )
  const user = userEvent.setup()
  const click = (name: string) => user.click(screen.getByRole('button', { name }))
  async function enter(text: string) {
    await click('文章で入力')
    const input = screen.getByRole('textbox', { name: /予定をひとことで/ })
    fireEvent.change(input, { target: { value: text } })
    return input
  }
  async function review(text: string) {
    await enter(text)
    await click('下書きを確認')
  }
  return { user, click, enter, review, calls, onSaved, onCancel }
}

function change(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}

beforeEach(() => {
  // 日本は月曜、UTC はまだ日曜。カレンダーの選択日は別の日。
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-21T00:10:00+09:00'))
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('文章で入力してから通常の予定フォームで確認する', () => {
  it('選択日を保ち、時刻と車の時間を直してから一度だけ保存する', async () => {
    const { user, enter, click, calls, onSaved } = openForm()
    expect(screen.getByLabelText('件名')).toHaveValue('')
    const input = await enter('14-16時、買い物、車あり')
    expect(document.body).toHaveTextContent('選択日')
    expect(document.body).toHaveTextContent('13:30')
    expect(document.body).toHaveTextContent('16:30')
    fireEvent.compositionStart(input)
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
    fireEvent.compositionEnd(input)
    await user.click(input)
    await user.keyboard('{Enter}')
    expect(input).toBeInTheDocument()
    await click('下書きを確認')
    expect(screen.getByLabelText('件名')).toHaveValue('買い物')
    expect(screen.getByLabelText('始まりの日')).toHaveValue('2026-12-31')
    expect(screen.getByLabelText('始まりの時刻')).toHaveValue('14:00')
    expect(screen.getByLabelText('終わりの時刻')).toHaveValue('16:00')
    expect(screen.getByLabelText('車を使う')).toBeChecked()
    expect(screen.getByLabelText('出発')).toHaveValue('13:30')
    expect(screen.getByLabelText('返却')).toHaveValue('16:30')
    change('終わりの時刻', '16:30')
    change('出発', '13:00')
    expect(calls).toEqual([])
    await user.dblClick(screen.getByRole('button', { name: '保存する' }))
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
    expect(calls).toEqual([
      {
        key: 'POST /api/events',
        body: {
          title: '買い物',
          allDay: false,
          startAt: S + 14 * 3600,
          endAt: S + 16.5 * 3600,
          car: { startAt: S + 13 * 3600, endAt: S + 17 * 3600 },
          memberIds: [],
          visibility: 'full',
          location: null,
          memo: null,
          rrule: null,
        },
      },
    ])
  })

  it('ホームでは今日を補い、確認後に日付が変わっても反映した日時は保つ', async () => {
    const { enter, click, calls } = openForm({ fromHome: true })
    await enter('9:30 病院')
    expect(document.body).toHaveTextContent('今日')
    expect(document.body).toHaveTextContent('10:30')
    expect(document.body).toHaveTextContent('仮')
    await click('下書きを確認')
    expect(screen.getByLabelText('始まりの日')).toHaveValue('2026-12-21')
    expect(screen.getByLabelText('終わりの時刻')).toHaveValue('10:30')
    vi.setSystemTime(new Date('2026-12-22T00:01:00+09:00'))
    await click('保存する')
    expect(calls[0]?.body).toMatchObject({
      startAt: startOfDay({ y: 2026, m: 12, d: 21 }) + 9.5 * 3600,
      car: null,
    })
  })

  it('入力中に日付が変わると「明日」を再計算し、もう一度確認してから反映する', async () => {
    const { enter, click, calls } = openForm()
    const input = await enter('明日15時から歯医者')
    vi.setSystemTime(new Date('2026-12-22T00:01:00+09:00'))
    await click('下書きを確認')
    expect(input).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('日付が変わりました')
    expect(calls).toEqual([])
    await click('下書きを確認')
    expect(screen.getByLabelText('始まりの日')).toHaveValue('2026-12-23')
    expect(screen.getByLabelText('件名')).toHaveValue('歯医者')
  })

  it('入力を不正な時刻に直すと以前の候補を使えず、手入力に戻れる', async () => {
    const { enter, click, calls, onCancel } = openForm()
    change('件名', '手入力の予定')
    const input = await enter('14-16時 買い物 車あり')
    expect(document.body).toHaveTextContent('13:30')
    fireEvent.change(input, { target: { value: '25時 買い物 車あり' } })
    expect(document.body).not.toHaveTextContent('13:30')
    expect(screen.getByRole('button', { name: '下書きを確認' })).toBeDisabled()
    await click('手入力')
    expect(screen.getByLabelText('件名')).toHaveValue('手入力の予定')
    expect(screen.getByLabelText('車を使う')).not.toBeChecked()
    expect(onCancel).not.toHaveBeenCalled()
    expect(calls).toEqual([])
  })

  it('例文を直して翌年の日付を確認でき、手入力に戻ると原文を破棄する', async () => {
    const { click, calls } = openForm()
    await click('文章で入力')
    await click('旅行')
    expect(document.body).toHaveTextContent('72時間')
    expect(document.body).toHaveTextContent('12/25 24:00')
    const input = screen.getByRole('textbox', { name: /予定をひとことで/ })
    fireEvent.change(input, { target: { value: '1/2 終日 初詣 車なし' } })
    expect(document.body).toHaveTextContent('2027年1月2日')
    expect(document.body).toHaveTextContent('年を確認')
    expect(document.body).toHaveTextContent('車は使わない')
    await click('手入力')
    await click('文章で入力')
    expect(screen.getByRole('textbox', { name: /予定をひとことで/ })).toHaveValue('')
    expect(calls).toEqual([])
  })

  it('置き換えをやめると定型の件名と時間が残る', async () => {
    const { user, click, review, onCancel, calls } = openForm()
    await user.click(screen.getByRole('button', { name: /送迎/ }))
    await review('明日12時 通院')
    await click('やめる')
    expect(screen.getByLabelText('件名')).toHaveValue('送迎')
    expect(screen.getByLabelText('始まりの日')).toHaveValue('2026-12-31')
    expect(screen.getByLabelText('終わりの時刻')).toHaveValue('10:30')
    expect(onCancel).not.toHaveBeenCalled()
    expect(calls).toEqual([])
  })

  it('置き換えても家族・非公開・場所・メモ・通知を保ち、旧所要時間を解除する', async () => {
    const { user, click, review, calls, onSaved } = openForm()
    change('件名', '元の用事')
    await click('30分')
    await user.click(screen.getByLabelText('あお'))
    await user.click(screen.getByLabelText('完全非公開'))
    await user.click(screen.getByText('場所・メモ・繰り返し・通知'))
    change('場所', '駅前')
    change('メモ', '持ち物')
    await user.selectOptions(screen.getByLabelText('自分への通知'), '15分前')
    await review('14-16時 買い物 車あり')
    await click('置き換える')
    expect(screen.getByRole('note')).toHaveTextContent('あなたの名前は家族に見えます')
    change('始まりの時刻', '13:00')
    expect(screen.getByLabelText('終わりの時刻')).toHaveValue('16:00')
    expect(calls).toEqual([])
    await click('保存する')
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce())
    expect(calls[0]?.body).toMatchObject({
      title: '買い物',
      memberIds: ['m1'],
      visibility: 'private',
      location: '駅前',
      memo: '持ち物',
      car: { startAt: S + 12.5 * 3600, endAt: S + 16.5 * 3600 },
    })
    expect(calls[1]).toEqual({ key: 'PUT /api/notify/reminders/e1', body: { minutesBefore: 15 } })
  })
})

describe('文章から付けた車の予約', () => {
  it('時刻指定を終日に替えると車の前後30分を外し、戻すと一度だけ足す', async () => {
    const { user, review, calls } = openForm()
    await review('14-16時 通院 車あり')
    await user.click(screen.getByLabelText('終日'))
    expect(document.body).toHaveTextContent('24時間')
    await user.click(screen.getByLabelText('終日'))
    expect(screen.getByLabelText('出発')).toHaveValue('13:30')
    expect(screen.getByLabelText('返却')).toHaveValue('16:30')
    expect(calls).toEqual([])
  })

  it.each([
    ['終日 帰省 車', '2026-12-31', 1],
    ['2泊3日 帰省 🚗', '2027-01-02', 3],
  ] as const)('最終日を含め、前後の余裕を付けない %s', async (raw, last, days) => {
    const { review, click, calls } = openForm()
    await review(raw)
    expect(screen.getByLabelText('終日')).toBeChecked()
    expect(screen.getByLabelText('終わりの日')).toHaveValue(last)
    expect(document.body).toHaveTextContent(`${days * 24}時間`)
    await click('保存する')
    const range = { startAt: S, endAt: S + DAY * days }
    expect(calls[0]?.body).toMatchObject({ title: '帰省', allDay: true, ...range, car: range })
  })

  it('最終日を修正すると再計算し、車が8日間なら保存せず7日間まで受け付ける', async () => {
    const { review, click, calls } = openForm()
    await review('明後日から3日間 旅行 車')
    expect(screen.getByLabelText('始まりの日')).toHaveValue('2026-12-23')
    expect(screen.getByLabelText('終わりの日')).toHaveValue('2026-12-25')
    change('終わりの日', '2026-12-30')
    await click('保存する')
    expect(screen.getByRole('alert')).toHaveTextContent('7日間まで')
    expect(calls).toEqual([])
    change('終わりの日', '2026-12-29')
    expect(document.body).toHaveTextContent('168時間')
    await click('保存する')
    const range = { startAt: S - 8 * DAY, endAt: S - DAY }
    expect(calls[0]?.body).toMatchObject({ ...range, car: range })
  })

  it.each([
    ['0:15〜1:00 通院 車', -15, 90, '前日 23:45'],
    ['23:00〜23:45 通院 車', 22 * 60 + 30, 24 * 60 + 15, '翌日 0:15'],
  ] as const)('車の前後30分が日付をまたぐ %s', async (raw, start, end, label) => {
    const { enter, click, calls } = openForm()
    await enter(raw)
    expect(document.body).toHaveTextContent(label)
    await click('下書きを確認')
    await click('保存する')
    expect(calls[0]?.body).toMatchObject({ car: { startAt: S + start * 60, endAt: S + end * 60 } })
  })

  it('重複時は予定を残し、車だけ外して保存し直せる', async () => {
    let first = true
    const { review, click, calls } = openForm({
      save: () => {
        if (!first) return Response.json({ event: existing }, { status: 201 })
        first = false
        return Response.json(
          {
            error: { code: 'car_conflict', message: '車の予約が重なっています' },
            conflicts: [
              {
                id: 'c1',
                mine: false,
                label: '車の予約あり',
                reservedBy: 'm1',
                startAt: S + 14 * 3600,
                endAt: S + 15 * 3600,
              },
            ],
          },
          { status: 409 },
        )
      },
    })
    await review('14-16時、買い物、車あり')
    await click('保存する')
    expect(await screen.findByRole('alert')).toHaveTextContent('車の予約が重なっています')
    expect(screen.getByLabelText('件名')).toHaveValue('買い物')
    await click('車を予約せず予定だけ保存')
    expect(calls[1]?.body).toMatchObject({ title: '買い物', car: null })
  })
})

describe('既存の予定と繰り返しを保護する', () => {
  it.each(['event', 'occurrence', 'split'] as const)(
    '編集では文章入力を出さない %s',
    async (mode) => {
      openForm({
        mode,
        event:
          mode === 'event'
            ? existing
            : { ...existing, rrule: 'FREQ=WEEKLY', occurrenceKey: existing.startAt },
      })
      if (mode === 'event') await screen.findByLabelText('自分への通知')
      expect(screen.getByLabelText('件名')).toHaveValue('体操')
      expect(screen.queryByRole('button', { name: '文章で入力' })).not.toBeInTheDocument()
    },
  )

  it('新規でも繰り返し入力済みなら文章で置き換えられない', async () => {
    const { user } = openForm()
    await user.click(screen.getByText('場所・メモ・繰り返し・通知'))
    await user.selectOptions(screen.getByLabelText('繰り返し'), '毎日')
    expect(screen.getByRole('button', { name: '文章で入力' })).toBeDisabled()
    expect(screen.queryByRole('textbox', { name: /予定をひとことで/ })).not.toBeInTheDocument()
    expect(screen.getByLabelText('繰り返し')).toHaveValue('daily')
  })
})
