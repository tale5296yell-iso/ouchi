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
  return TABS.find((t) => t.path === first) ?? TABS[0]
}
