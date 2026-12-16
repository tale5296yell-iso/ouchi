import type { ReactNode } from 'react'

import { TABS, type Tab } from './tabs'

type Props = { tab: Tab; onNavigate: (path: string) => void; children: ReactNode }

/*
 * 画面の枠。上にタブの色のヘッダー、下に5つのタブ。
 * 選択中のタブは、背景の色だけでなく、文字の太さと上線でも示す（docs/design/README.md）。
 */
export function Layout({ tab, onNavigate, children }: Props) {
  return (
    <div data-tab={tab.id} className="flex min-h-dvh flex-col">
      <header className="bg-linear-to-b from-(--tab-header) to-paper px-5 pt-[calc(1rem+env(safe-area-inset-top))] pb-4">
        <div className="mx-auto flex max-w-md items-baseline justify-between gap-3">
          <h1 className="text-2xl text-(--tab-strong)">{tab.label}</h1>
          <span className="font-heading font-bold text-home-strong">おうち</span>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-5 px-5 pb-[calc(6rem+env(safe-area-inset-bottom))]">
        {children}
      </main>

      <nav
        aria-label="タブ"
        className="fixed inset-x-0 bottom-0 z-10 border-t border-ink/10 bg-paper/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
      >
        <ul className="mx-auto grid max-w-md grid-cols-5">
          {TABS.map((t) => {
            const selected = t.id === tab.id
            const Icon = t.icon
            return (
              <li key={t.id} data-tab={t.id}>
                <a
                  href={t.path}
                  aria-current={selected ? 'page' : undefined}
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
                    e.preventDefault()
                    onNavigate(t.path)
                  }}
                  className={`flex min-h-14 flex-col items-center justify-center gap-0.5 border-t-3 px-1 py-1 leading-tight ${
                    selected
                      ? 'border-(--tab-strong) bg-(--tab-selected) font-bold text-(--tab-strong)'
                      : 'border-transparent text-ink/70'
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
