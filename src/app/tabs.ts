import {
  Backpack,
  CalendarDays,
  House,
  ListTodo,
  type LucideIcon,
  UtensilsCrossed,
} from 'lucide-react'

/** 下の5つのタブ（requirements.md の画面。色は docs/design/README.md の表） */
export type TabId = 'home' | 'schedule' | 'todo' | 'kondate' | 'life'

export type Tab = { id: TabId; label: string; path: string; icon: LucideIcon }

export const TABS: readonly Tab[] = [
  { id: 'home', label: 'ホーム', path: '/', icon: House },
  { id: 'schedule', label: '予定', path: '/schedule', icon: CalendarDays },
  { id: 'todo', label: 'Todo', path: '/todo', icon: ListTodo },
  { id: 'kondate', label: 'こんだて', path: '/kondate', icon: UtensilsCrossed },
  { id: 'life', label: '暮らし', path: '/life', icon: Backpack },
]

/** URL のパスからタブを決める。知らないパスはホーム */
export function tabFromPath(pathname: string): Tab {
  const first = `/${pathname.split('/')[1] ?? ''}`
  // 明日の準備は暮らしの配色で、暮らしのタブの中の画面（docs/design/README.md）
  if (first === '/prep') return TABS.find((t) => t.id === 'life') ?? TABS[0]
  return TABS.find((t) => t.path === first) ?? TABS[0]
}

/** タブの中の画面の見出し（無ければタブの名前） */
const TITLES: Record<string, string> = {
  '/todo': 'やること',
  '/prep': '明日の準備',
  '/life/guide': '使い方ガイド',
  '/life/garbage': 'ゴミ出し',
  '/life/items': '日用品',
  '/life/settings': '設定',
}

export function titleOfPath(pathname: string): string | undefined {
  const p = pathname.replace(/\/$/, '')
  // 日用品の詳細（/life/items/<id>）も「日用品」
  return TITLES[p] ?? (p.startsWith('/life/items/') ? TITLES['/life/items'] : undefined)
}
