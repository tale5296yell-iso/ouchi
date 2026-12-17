import { Info, RefreshCw, RotateCcw, SendHorizontal, Sparkles } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { useLocation } from 'react-router'

import { AppHeader } from '@/kondate/components/AppHeader'
import { Button } from '@/kondate/components/ui/button'
import { Skeleton } from '@/kondate/components/ui/skeleton'
import { Textarea } from '@/kondate/components/ui/textarea'
import { cn } from '@/kondate/lib/utils'
import { ChatActionCard } from './ChatActionCard'
import { type ChatOpenState, chatExamples as examples } from './examples'
import {
  clearChat,
  isUnanswered,
  markChatSeen,
  resendChat,
  sendChat,
  updateChatAction,
  useChatState,
} from './useChatLog'

/*
 * AI に頼む（チャット）。文で頼むと、AI が「登録の案」を作る。
 * 案はカードで出し、人が確かめて「登録する」を押してから登録する（デザイン原則4）。
 * できること: 家にあるもの・買い物リストへの追加、献立に入れる、レシピの追加。
 * 送ることと返事を受け取ることは useChatLog.ts（画面の外）が行う。返事を待つ間にほかの画面へ移っても、返事は会話に入る。
 */

export function ChatPage() {
  const chat = useChatState()
  // ホームのカードで例を選んで開いたときは、その文を入れておく（送るのは人が押してから）
  const draft = (useLocation().state as ChatOpenState | null)?.draft
  const [text, setText] = useState(draft ?? '')
  const inputId = useId()
  const endRef = useRef<HTMLDivElement>(null)

  // 新しい返事が来たら、いちばん下を見せる。この画面を見ていれば「返事あり」の印は消す
  const count = chat.entries.length
  useEffect(() => {
    if (count > 0) endRef.current?.scrollIntoView({ block: 'end' })
    markChatSeen()
  }, [count])

  function submit(message: string) {
    if (!message.trim() || chat.thinking) return
    sendChat(message)
    setText('')
  }

  const unanswered = isUnanswered(chat)

  return (
    <>
      <AppHeader title="AIに頼む" />
      <div className="flex flex-col gap-4 pb-4">
        {chat.entries.length === 0 ? (
          <div className="flex flex-col gap-3 rounded-lg border bg-card p-5">
            <p className="flex items-center gap-2 font-heading text-lg font-bold">
              <Sparkles aria-hidden className="size-5 text-primary" />
              文で頼むと、登録の案を作ります
            </p>
            <p className="text-muted-foreground">
              家にあるもの・買い物リスト・献立・レシピをまとめて登録できます。案を確かめて「登録する」を押すまでは、何も変わりません。
            </p>
            <p className="font-bold">たとえば（押すと入力欄に入ります）</p>
            <ul className="flex flex-col gap-2">
              {examples.map((ex) => (
                <li key={ex}>
                  <button
                    type="button"
                    onClick={() => setText(ex)}
                    className="flex min-h-12 w-full items-center rounded-md border border-input bg-background px-3 py-2 text-left outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50"
                  >
                    {ex}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="flex justify-end">
            <Button variant="ghost" onClick={() => clearChat()}>
              <RotateCcw aria-hidden />
              会話を消す
            </Button>
          </div>
        )}

        <ol aria-label="会話" className="flex flex-col gap-4 empty:hidden">
          {chat.entries.map((entry) =>
            entry.role === 'user' ? (
              <li key={entry.id} className="flex justify-end">
                <p className="max-w-[85%] rounded-lg rounded-br-sm bg-accent px-4 py-3 break-words whitespace-pre-wrap text-accent-foreground">
                  <span className="sr-only">あなた: </span>
                  {entry.text}
                </p>
              </li>
            ) : (
              <li key={entry.id} className="flex flex-col gap-3">
                <div className="max-w-[92%] rounded-lg rounded-bl-sm border bg-card px-4 py-3">
                  <p className="break-words whitespace-pre-wrap">
                    <span className="sr-only">AI: </span>
                    {entry.text}
                  </p>
                  {entry.source === 'rule' && (
                    <p className="mt-2 flex items-center gap-1 text-sm text-muted-foreground">
                      <Info aria-hidden className="size-4" />
                      AI を使わずに読み取りました
                    </p>
                  )}
                </div>
                {entry.actions.map((action) => (
                  <ChatActionCard
                    key={action.id}
                    action={action}
                    onChange={(update) => updateChatAction(action.id, update)}
                  />
                ))}
              </li>
            ),
          )}
        </ol>

        {chat.thinking && (
          <div role="status" className="flex flex-col gap-2">
            <span className="text-muted-foreground">
              考えています…（少し時間がかかります。ほかの画面へ移っても、返事はここに届きます）
            </span>
            <Skeleton className="h-16 w-3/4" />
          </div>
        )}
        {unanswered && (
          <div
            role="alert"
            className="flex flex-col items-start gap-2 rounded-lg border bg-card p-4"
          >
            <p className="font-bold">
              {chat.failed ? '送れませんでした' : '返事を受け取れませんでした'}
            </p>
            <p className="text-muted-foreground">
              {chat.failed ??
                'アプリを閉じたり読み込み直したりすると、返事を受け取れないことがあります。'}
            </p>
            <Button variant="outline" onClick={() => resendChat()}>
              <RefreshCw aria-hidden />
              もう一度送る
            </Button>
          </div>
        )}
        <div ref={endRef} />
      </div>

      <form
        className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] -mx-4 flex items-end gap-2 border-t bg-background/95 px-4 py-3 backdrop-blur lg:bottom-0"
        onSubmit={(e) => {
          e.preventDefault()
          void submit(text)
        }}
      >
        <label htmlFor={inputId} className="sr-only">
          AI に頼むこと
        </label>
        <Textarea
          id={inputId}
          value={text}
          rows={2}
          maxLength={2000}
          placeholder="例: 家に卵と小松菜があります"
          onChange={(e) => setText(e.target.value)}
          className={cn('min-h-12 flex-1 resize-none')}
        />
        <Button type="submit" disabled={!text.trim() || chat.thinking} aria-label="送る">
          <SendHorizontal aria-hidden />
          <span className="max-[380px]:sr-only">送る</span>
        </Button>
      </form>
    </>
  )
}
