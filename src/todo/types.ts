/* Todo の画面の型（server/todos/share.ts の応答と同じ形） */

export type TodoKind = 'shared' | 'personal' | 'assigned'
export type Repeat = 'daily' | 'weekly' | 'monthly'

export type Todo = {
  id: string
  mine: boolean
  kind: TodoKind
  ownerMemberId: string | null
  assigneeMemberId: string | null
  title: string
  memo: string | null
  priority: number
  dueAt: number | null
  repeat: Repeat | null
  showOnCalendar: boolean
  version: number
  items: { id: string; title: string; done: boolean }[]
  done: { by: string | null; at: number } | null
  occurrenceKey: string
  /** 紐づく予定（見る人に内容まで見える予定のときだけ） */
  eventId: string | null
  eventTitle: string | null
}

export type HistoryRow = {
  todoId: string
  title: string
  kind: TodoKind
  occurrenceKey: string
  completedAt: number
  completedBy: string | null
}

export const PRIORITIES = ['低', '中', '高', '緊急'] as const

export const KIND_LABELS: Record<TodoKind, string> = {
  shared: '家族共通',
  assigned: '担当者を決める',
  personal: '自分だけ（個人用）',
}

export const REPEAT_LABELS: Record<Repeat, string> = {
  daily: '毎日',
  weekly: '毎週',
  monthly: '毎月',
}
