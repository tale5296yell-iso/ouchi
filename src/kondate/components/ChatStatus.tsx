import { LoaderCircle, Sparkles } from 'lucide-react'

import { useChatState } from '@/kondate/features/chat/useChatLog'

/*
 * 「AIに頼む」の入口に出す、返事の状態（2026-11-30）。
 * 返事を待つ間にほかの画面へ移っても、考え中か・返事が届いたかが分かるように。色だけでなく文字で示す。
 */
export type ChatStatus = 'idle' | 'thinking' | 'unseen'

export function useChatStatus(): ChatStatus {
  const s = useChatState()
  if (s.thinking) return 'thinking'
  return s.unseen ? 'unseen' : 'idle'
}

/** ヘッダーのボタンの中身（スマホ）。いつもは「✨AIに頼む」 */
export function ChatButtonContent({ status }: { status: ChatStatus }) {
  if (status === 'thinking') {
    return (
      <>
        <LoaderCircle aria-hidden className="motion-safe:animate-spin" />
        AI 考え中…
      </>
    )
  }
  if (status === 'unseen') {
    return (
      <>
        <Sparkles aria-hidden />
        AIの返事あり
      </>
    )
  }
  return (
    <>
      <Sparkles aria-hidden />
      AIに頼む
    </>
  )
}

/** サイドバー（PC）の「AIに頼む」の後ろに付ける小さな札 */
export function ChatStatusTag({ status }: { status: ChatStatus }) {
  if (status === 'idle') return null
  return (
    <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-sm font-bold text-primary-foreground">
      {status === 'thinking' && (
        <LoaderCircle aria-hidden className="size-3.5 motion-safe:animate-spin" />
      )}
      {status === 'thinking' ? '考え中' : '返事あり'}
    </span>
  )
}
