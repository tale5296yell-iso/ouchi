import { House } from 'lucide-react'
import { createContext, type ReactNode, useContext, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'

import { KeepAwakeContext, useKeepAwake } from '@/pwa/keepAwake'
import { TABS, type Tab } from './tabs'

type Props = {
  tab: Tab
  onNavigate: (path: string) => void
  children: ReactNode
  /** タブの中の画面の見出し（明日の準備など）。無ければタブの名前（ホームは今日の日付） */
  title?: string
}

// 切り替えの状態は各画面に置いたまま、ボタンだけ見出しの横に表示する。
const TitleSlot = createContext<HTMLDivElement | null>(null)

export function TitleActions({ children }: { children: ReactNode }) {
  const slot = useContext(TitleSlot)
  return slot ? createPortal(children, slot) : children
}

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土']

/** 日本時間の「12月19日（土）」と「10:00」 */
export function jstLabels(now: number) {
  const d = new Date(now + 9 * 3600 * 1000)
  return {
    date: `${d.getUTCMonth() + 1}月${d.getUTCDate()}日（${WEEKDAYS[d.getUTCDay()]}）`,
    time: `${d.getUTCHours()}:${String(d.getUTCMinutes()).padStart(2, '0')}`,
  }
}

/** 1分ごとに変わる今の時刻 */
function useNow() {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(id)
  }, [])
  return now
}

/*
 * 画面の枠（段階U の U-1。docs/design/screens の見本に合わせる）。
 * - 上：左に深緑の家のロゴと「おうち」、右に日付（ホームは時刻）。その下に大きな見出し（ホームは今日の日付）
 * - 下：5つのタブ。選択中は、背景の色・文字の太さ・上の短い線で示す（docs/design/README.md）
 */
export function Layout({ tab, onNavigate, children, title }: Props) {
  const awake = useKeepAwake()
  const { date } = jstLabels(useNow())
  const [slot, setSlot] = useState<HTMLDivElement | null>(null)
  const schedule = tab.id === 'schedule'
  const home = tab.id === 'home' && !title
  const heading = (
    <h1 className="text-[1.6875rem] text-(--tab-strong) leading-snug tracking-[0.025em]">
      {title ?? tab.label}
    </h1>
  )
  return (
    <div data-tab={tab.id} className="flex min-h-dvh flex-col">
      {/* ホームは、ロゴ・日付を上部の空の中に置く（U2-1。HomeHero） */}
      {!home && (
        <header className="bg-linear-to-b from-(--tab-header) to-transparent px-5 pt-[calc(1.25rem+env(safe-area-inset-top))] pb-3">
          <div className={`mx-auto flex max-w-md flex-col ${schedule ? 'gap-2' : 'gap-4'}`}>
            <div className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-2 whitespace-nowrap font-heading font-bold text-[min(1.3rem,6.5vw)] text-home-strong tracking-[0.07em]">
                <span
                  aria-hidden
                  className="grid size-[1.9rem] place-items-center rounded-[0.6rem] bg-linear-135 from-[#287b61] to-[#164c42] shadow-[0_2px_4px_#18483320]"
                >
                  <House className="size-[1.15rem] text-[#fffcf2]" strokeWidth={2.2} />
                </span>
                おうち
              </span>
              <span className="text-muted-foreground text-[min(0.8125rem,4.4vw)] tracking-wide">
                {date}
              </span>
            </div>
            {schedule ? (
              <div className="flex items-center justify-between gap-2">
                {heading}
                <div ref={setSlot} className="min-w-0 max-w-56 flex-1 empty:hidden" />
              </div>
            ) : (
              heading
            )}
          </div>
        </header>
      )}

      <main
        key={tab.id}
        className="tab-content mx-auto flex w-full max-w-md flex-1 flex-col gap-5 overflow-x-clip px-5 pt-1 pb-[calc(6.5rem+env(safe-area-inset-bottom))]"
      >
        <KeepAwakeContext value={awake}>
          <TitleSlot value={slot}>{children}</TitleSlot>
        </KeepAwakeContext>
      </main>

      {awake.notice && (
        <div
          className="fixed inset-x-4 top-[calc(0.75rem+env(safe-area-inset-top))] z-50 mx-auto max-w-sm rounded-2xl border border-border bg-card text-center text-sm shadow-lg"
          role="status"
        >
          <button type="button" className="w-full p-3">
            消灯防止が一時停止中です。タップで再試行します。
          </button>
        </div>
      )}

      <nav
        aria-label="タブ"
        className="fixed inset-x-0 bottom-0 z-10 border-border border-t bg-card/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-5px_16px_#4b422304] backdrop-blur"
      >
        <ul className="mx-auto grid max-w-md grid-cols-5 gap-1 px-2 pt-2 pb-1.5">
          {TABS.map((t) => {
            const selected = t.id === tab.id
            const Icon = t.icon
            return (
              <li key={t.id} data-tab={t.id} className="relative">
                {selected && (
                  <span
                    aria-hidden
                    className="-top-2 absolute left-1/2 h-[3px] w-7 -translate-x-1/2 rounded-full bg-(--tab-strong)"
                  />
                )}
                <a
                  href={t.path}
                  aria-current={selected ? 'page' : undefined}
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
                    e.preventDefault()
                    onNavigate(t.path)
                  }}
                  className={`flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-2xl px-1 py-1 leading-tight ${
                    selected
                      ? 'bg-(--tab-selected) font-bold text-(--tab-strong)'
                      : 'text-muted-foreground'
                  }`}
                >
                  <Icon
                    aria-hidden
                    className="size-6 shrink-0"
                    strokeWidth={selected ? 2.4 : 1.8}
                  />
                  {/* 文字を大きくしても折り返さないよう、画面の幅で上限を決める */}
                  <span className="whitespace-nowrap text-[min(0.75rem,3.3vw)]">{t.label}</span>
                </a>
              </li>
            )
          })}
        </ul>
      </nav>
    </div>
  )
}
