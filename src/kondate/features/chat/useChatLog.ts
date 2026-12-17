import { useSyncExternalStore } from 'react'

import { api, CHAT_MAX_MESSAGES, type ChatAction, type ChatReply } from '@/kondate/api'
import { chatContextNames } from '@/kondate/db/shopping'
import { describeItemChange } from '@/kondate/lib/chatEdits'
import { today } from '@/kondate/lib/date'
import { newId } from '@/kondate/lib/id'
import { onWipe } from '@/kondate/scope'

/*
 * 「AI に頼む」の会話と、送ってから返事を待つ間の状態（2026-11-30 に画面の外へ出した）。
 * 画面（ChatPage）の中に置くと、返事を待つ間にほかのタブへ移ったとき画面ごと捨てられ、
 * サーバーは返事を作り終えている（費用もかかる）のに、受け取った返事を書く場所がなくて消えていた。
 * いまはこのモジュールが送って受け取るので、画面を移っても返事は会話に入る。
 * おうちでは会話も端末に保存せず、メモリの中だけに持つ（再読み込みで消える。kondate-merge.md の 4.13）。
 * ログアウト・所属の変更で控えを消すときも消す。
 * 最後が自分の発言のまま返事がないときは、画面で「もう一度送る」を出す。
 * 案（actions）は、登録したか・やめたか・外した品目も一緒に覚える。
 */

export type ActionStatus = 'open' | 'applied' | 'dismissed'
export type LoggedAction = ChatAction & { status: ActionStatus; result?: string }

export type ChatEntry =
  | { id: string; role: 'user'; text: string }
  | {
      id: string
      role: 'assistant'
      text: string
      source: ChatReply['source']
      actions: LoggedAction[]
    }

export type ChatState = {
  entries: ChatEntry[]
  /** 返事を待っている */
  thinking: boolean
  /** 送れなかった理由（次に送るまで出す） */
  failed: string | null
  /** 返事が届いたが、まだ会話の画面で見ていない */
  unseen: boolean
}

let state: ChatState = { entries: [], thinking: false, failed: null, unseen: false }
const listeners = new Set<() => void>()
/** 「会話を消す」で増やす。消す前に送った分の返事は捨てる */
let generation = 0

function set(patch: Partial<ChatState>) {
  state = { ...state, ...patch }
  for (const l of listeners) l()
}

// ログアウト・所属の変更：会話も捨てる（送っている最中の返事も受け取らない）
onWipe(() => {
  generation++
  set({ entries: [], thinking: false, failed: null, unseen: false })
})

function subscribe(l: () => void) {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function getChatState(): ChatState {
  return state
}

export function useChatState(): ChatState {
  return useSyncExternalStore(subscribe, getChatState, getChatState)
}

/** 最後が自分の発言で、返事を待っていない（読み込み直した・アプリを閉じたなどで返事を受け取れなかった） */
export function isUnanswered(s: ChatState): boolean {
  return !s.thinking && s.entries.at(-1)?.role === 'user'
}

async function request(entries: ChatEntry[]) {
  const gen = generation
  set({ thinking: true, failed: null })
  try {
    const names = await chatContextNames()
    const reply = await api.sendChat({
      messages: toApiMessages(entries).slice(-CHAT_MAX_MESSAGES),
      today: today(),
      ...names,
    })
    if (gen !== generation) return
    set({
      entries: [
        ...state.entries,
        {
          id: newId('cm'),
          role: 'assistant',
          text: reply.text,
          source: reply.source,
          actions: reply.actions.map((a) => ({ ...a, status: 'open' as const })),
        },
      ],
      unseen: true,
    })
  } catch (e) {
    if (gen !== generation) return
    set({ failed: e instanceof Error ? e.message : '送れませんでした' })
  } finally {
    if (gen === generation) set({ thinking: false })
  }
}

/** 送る（返事を待っている間は送らない） */
export function sendChat(text: string) {
  const trimmed = text.trim()
  if (!trimmed || state.thinking) return
  const entries: ChatEntry[] = [...state.entries, { id: newId('cm'), role: 'user', text: trimmed }]
  set({ entries })
  void request(entries)
}

/** 返事を受け取れなかった最後の発言を、もう一度送る */
export function resendChat() {
  if (state.thinking || state.entries.at(-1)?.role !== 'user') return
  void request(state.entries)
}

export function updateChatAction(actionId: string, update: (a: LoggedAction) => LoggedAction) {
  set({
    entries: state.entries.map((entry) =>
      entry.role === 'assistant'
        ? { ...entry, actions: entry.actions.map((a) => (a.id === actionId ? update(a) : a)) }
        : entry,
    ),
  })
}

export function clearChat() {
  generation++
  set({ entries: [], thinking: false, failed: null, unseen: false })
}

/** 会話の画面で返事を見た */
export function markChatSeen() {
  if (state.unseen) set({ unseen: false })
}

/** AI に送る会話。案は「何を何件の案を出したか・どうなったか」を文に直して添える */
export function toApiMessages(entries: ChatEntry[]) {
  return entries.map((e) => {
    if (e.role === 'user') return { role: 'user' as const, text: e.text }
    const notes = e.actions.map((a) => `（${describeAction(a)}: ${statusLabel[a.status]}）`)
    return { role: 'assistant' as const, text: [e.text, ...notes].join('\n').slice(0, 2000) }
  })
}

const statusLabel: Record<ActionStatus, string> = {
  open: 'まだ決めていない',
  applied: '反映した',
  dismissed: 'やめた',
}

export function describeAction(a: ChatAction): string {
  switch (a.kind) {
    case 'pantry':
      return `家にあるものに ${a.items.map((i) => i.name).join('、')} を足す案`
    case 'shopping':
      return `買い物リストに ${a.items.map((i) => i.name).join('、')} を足す案`
    case 'meals':
      return `献立に ${a.meals.map((m) => `${m.date} ${m.slot === 'lunch' ? '昼' : '夜'} ${m.title}`).join('、')} を入れる案`
    case 'recipes':
      return `レシピ ${a.recipes.map((r) => r.name).join('、')} を足す案`
    case 'pantryChanges':
      return `家にあるものを変える案（${a.changes.map(describeItemChange).join('、')}）`
    case 'shoppingChanges':
      return `買い物リストを変える案（${a.changes.map(describeItemChange).join('、')}）`
    case 'recipeChanges':
      return `レシピを変える案（${a.changes
        .map((c) => (c.action === 'delete' ? `${c.name}を削除` : `${c.name}を書き換え`))
        .join('、')}）`
  }
}
