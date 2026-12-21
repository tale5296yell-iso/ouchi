import { CloudOff, PartyPopper, Plus, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'

import { type Member, useHousehold } from '@/kondate/api'
import { AppHeader } from '@/kondate/components/AppHeader'
import { EmptyState } from '@/kondate/components/EmptyState'
import { Button } from '@/kondate/components/ui/button'
import { Progress } from '@/kondate/components/ui/progress'
import { Skeleton } from '@/kondate/components/ui/skeleton'
import { showUndoToast } from '@/kondate/components/ui/sonner'
import type { ShoppingItem } from '@/kondate/db'
import {
  addItem,
  clearCheckedItems,
  deleteItem,
  restoreItem,
  restoreItems,
  setChecked,
  updateItem,
  usePantryItems,
  useShoppingItems,
} from '@/kondate/db/shopping'
import { useIsOffline } from '@/kondate/db/sync'
import { startOfWeek } from '@/kondate/lib/date'
import { normalizeFoodName } from '@/kondate/lib/foodCatalog'
import { useOperatorId } from '@/kondate/lib/operator'
import { sections } from '@/kondate/lib/sections'
import { readJson, writeJson } from '@/kondate/lib/storage'
import { useToday } from '@/kondate/lib/useToday'
import { cn } from '@/kondate/lib/utils'
import { AddFab } from './AddFab'
import { CategorySection } from './CategorySection'
import { ItemSheet } from './ItemSheet'
import { NextWeekList } from './NextWeekList'
import { PantryView } from './PantryView'
import { useSettling } from './useSettling'

/** next=来週用（来週の献立の材料が自動で並ぶ）、buy=いつでも用（手で足す）、home=家にあるもの */
type Tab = 'next' | 'buy' | 'home'
const TAB_KEY = 'kondate:shopping-tab'
const tabs = [
  ['next', '来週用'],
  ['buy', 'いつでも'],
  ['home', '家にある'],
] as const
const isTab = (v: unknown): v is Tab => v === 'next' || v === 'buy' || v === 'home'

/** 家にあるもの（数が1以上）の名前。買い物リストの「在庫あり」に使う */
function usePantryKeys(): ReadonlySet<string> {
  const pantry = usePantryItems()
  return useMemo(
    () =>
      new Set((pantry ?? []).filter((p) => p.quantity > 0).map((p) => normalizeFoodName(p.name))),
    [pantry],
  )
}

export function ShoppingPage() {
  // ?tab=home で「家にある」を開く（「AI に頼む」で家にあるものを登録したあとなど）。
  // それ以外は前に選んだタブ（はじめては「いつでも」）
  const [params] = useSearchParams()
  const requested = params.get('tab')
  const [tab, setTabState] = useState<Tab>(() =>
    isTab(requested) ? requested : (readJson<Tab>(TAB_KEY) ?? 'buy'),
  )
  const setTab = (v: Tab) => {
    setTabState(v)
    writeJson(TAB_KEY, v)
  }
  const pantryKeys = usePantryKeys()
  const today = useToday()
  const monday = startOfWeek(today)
  const [shown, setShown] = useState<string | null>(null)
  const current = shown === monday
  const [addSlot, setAddSlot] = useState<HTMLDivElement | null>(null)
  const tabLabel = (value: Tab) =>
    value === 'next' && current ? '今週分' : tabs.find(([v]) => v === value)?.[1]

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-1">
        <AppHeader title="買い物" />
        <div ref={setAddSlot} className="empty:hidden" />
      </div>
      <div
        role="tablist"
        aria-label="表示の切り替え"
        className="mb-3 grid grid-cols-3 gap-1 rounded-2xl bg-muted p-1"
      >
        {tabs.map(([value]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            onClick={() => setTab(value)}
            className={cn(
              'min-h-11 rounded-xl text-base outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
              tab === value
                ? 'bg-card font-bold shadow-sm inset-ring inset-ring-current'
                : 'text-muted-foreground',
              tab === value &&
                value === 'next' &&
                (current ? 'text-home-strong' : 'text-kondate-strong'),
            )}
          >
            {tabLabel(value)}
          </button>
        ))}
      </div>
      <div role="tabpanel" aria-label={tabLabel(tab)}>
        {tab === 'next' ? (
          <NextWeekList
            key={monday}
            today={today}
            current={current}
            onCurrent={(on) => setShown(on ? monday : null)}
            addSlot={addSlot}
            pantryKeys={pantryKeys}
          />
        ) : tab === 'buy' ? (
          <BuyList pantryKeys={pantryKeys} />
        ) : (
          <PantryView />
        )}
      </div>
    </div>
  )
}

function BuyList({ pantryKeys }: { pantryKeys: ReadonlySet<string> }) {
  const items = useShoppingItems()
  const household = useHousehold()
  const offline = useIsOffline()
  const { settling, settle } = useSettling()
  const [sheet, setSheet] = useState<{ open: boolean; item: ShoppingItem | null }>({
    open: false,
    item: null,
  })

  const members = useMemo(
    () => new Map<string, Member>((household.data?.members ?? []).map((m) => [m.id, m])),
    [household.data],
  )
  const operator = useOperatorId(household.data?.members ?? [])
  const ngFoods = household.data?.ngFoods ?? []

  function toggle(item: ShoppingItem) {
    if (item.checked) {
      void setChecked(item.id, false, null)
      return
    }
    settle(item.id)
    void setChecked(item.id, true, operator)
    showUndoToast(`${item.name}をチェックしました`, () => void setChecked(item.id, false, null))
  }

  async function remove(item: ShoppingItem) {
    const removed = await deleteItem(item.id)
    if (removed) showUndoToast(`${item.name}を削除しました`, () => void restoreItem(removed))
  }

  /** 買い終わった品目（チェック済み）をまとめて消す。取り消せる */
  async function clearChecked() {
    const removed = await clearCheckedItems()
    if (removed.length === 0) return
    showUndoToast(`購入済みの${removed.length}品を消しました`, () => void restoreItems(removed))
  }

  if (!items) {
    return (
      <div aria-busy="true" className="flex flex-col gap-3">
        <span className="sr-only">読み込み中</span>
        <Skeleton className="h-24" />
        <Skeleton className="h-40" />
      </div>
    )
  }

  const total = items.length
  const checked = items.filter((i) => i.checked).length
  const allDone = total > 0 && checked === total
  const openAdd = () => setSheet({ open: true, item: null })

  return (
    <div className="flex flex-col gap-4">
      {offline && (
        <p
          role="status"
          className="flex items-start gap-2 rounded-md bg-muted p-3 text-muted-foreground"
        >
          <CloudOff aria-hidden className="mt-0.5 size-5 shrink-0" />
          オフラインです。チェックはこの端末に保存し、つながったら送ります。
        </p>
      )}

      {total === 0 ? (
        <EmptyState
          emoji="🧺"
          title="買うものはありません"
          description="いつでも買うものを手で追加できます。来週の献立の材料は「来週用」に自動で並びます。"
          action={
            <Button onClick={openAdd}>
              <Plus aria-hidden />
              品目を追加
            </Button>
          }
        />
      ) : (
        <>
          <div className="flex flex-col gap-3 rounded-lg border bg-card p-4 shadow-sm dark:shadow-none">
            <div className="flex items-baseline justify-between">
              <p className="font-bold">{allDone ? '全部そろいました' : 'チェック済み'}</p>
              <p className="tabular-nums">
                <span className="text-2xl font-bold">{checked}</span>
                <span className="text-muted-foreground"> / {total} 品</span>
              </p>
            </div>
            <Progress
              value={Math.round((checked / total) * 100)}
              aria-label={`買い物の進み具合 ${checked} / ${total} 品`}
            />
            {checked > 0 && (
              <Button variant="outline" className="self-start" onClick={() => void clearChecked()}>
                <Trash2 aria-hidden />
                購入済みを消す（{checked}品）
              </Button>
            )}
          </div>

          {allDone && (
            <div className="flex items-center gap-3 rounded-lg border-2 border-success bg-success-soft p-4 text-success">
              <PartyPopper aria-hidden className="size-6 shrink-0" />
              <p className="font-bold">お疲れさまでした。買い物リストは全部そろいました。</p>
            </div>
          )}

          {sections.map((s) => {
            const rows = items.filter((i) => i.section === s.id)
            if (rows.length === 0) return null
            return (
              <CategorySection
                key={s.id}
                sectionId={s.id}
                items={rows}
                settling={settling}
                members={members}
                ngFoods={ngFoods}
                pantryKeys={pantryKeys}
                onToggle={toggle}
                onEdit={(item) => setSheet({ open: true, item })}
                onDelete={(item) => void remove(item)}
              />
            )
          })}

          {/* 右下の追加ボタンで最後の行が隠れないように */}
          <div aria-hidden className="h-16" />
          <AddFab label="品目を追加" onClick={openAdd} />
        </>
      )}

      <ItemSheet
        open={sheet.open}
        item={sheet.item}
        onOpenChange={(open) => setSheet((s) => ({ ...s, open }))}
        onSave={(input) => {
          if (sheet.item) void updateItem(sheet.item.id, input)
          else void addItem(input)
        }}
        onDelete={sheet.item ? () => void remove(sheet.item as ShoppingItem) : undefined}
      />
    </div>
  )
}
