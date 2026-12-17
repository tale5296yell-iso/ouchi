import { startOfDay } from '@/schedule/date'
import { dueLabel, END_OF_DAY, groupTodos } from './group'
import type { Todo } from './types'

/* Todo の一覧の振り分け（src/todo/group.ts） */

const S = startOfDay({ y: 2026, m: 12, d: 17 })
const NOW = S + 10 * 3600
const t = (id: string, over: Partial<Todo> = {}): Todo => ({
  id,
  mine: true,
  kind: 'shared',
  ownerMemberId: 'm1',
  assigneeMemberId: null,
  title: id,
  memo: null,
  priority: 1,
  dueAt: null,
  repeat: null,
  showOnCalendar: false,
  version: 1,
  items: [],
  done: null,
  occurrenceKey: 'once',
  eventId: null,
  eventTitle: null,
  ...over,
})

describe('Todo の振り分け', () => {
  it('期限切れ・今日まで・これから・くりかえし・期限なし・完了に分け、緊急を先に', () => {
    const g = groupTodos(
      [
        t('過ぎた', { dueAt: NOW - 60 }),
        t('今夜', { dueAt: S + END_OF_DAY }),
        t('今夜・緊急', { dueAt: S + END_OF_DAY, priority: 3 }),
        t('明日', { dueAt: S + 86400 + 3600 }),
        t('毎週', { repeat: 'weekly', occurrenceKey: 'W2026-12-14' }),
        t('いつか'),
        t('済み', { dueAt: NOW - 60, done: { by: 'm1', at: NOW } }),
      ],
      NOW,
    )
    const ids = (k: keyof typeof g) => g[k].map((x) => x.id)
    expect(ids('overdue')).toEqual(['過ぎた'])
    expect(ids('today')).toEqual(['今夜・緊急', '今夜'])
    expect(ids('later')).toEqual(['明日'])
    expect(ids('repeating')).toEqual(['毎週'])
    expect(ids('noDue')).toEqual(['いつか'])
    expect(ids('done')).toEqual(['済み'])
  })

  it('期限の文：日付だけなら時刻を出さない', () => {
    expect(dueLabel(S + END_OF_DAY)).toBe('12/17 まで')
    expect(dueLabel(S + 15 * 3600)).toBe('12/17 15:00 まで')
  })
})
