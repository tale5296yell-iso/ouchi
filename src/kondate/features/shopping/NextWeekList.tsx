import { CloudOff, CookingPot, PartyPopper, Plus, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router'

import { type Member, useHousehold, useWeekPlan } from '@/kondate/api'
import { EmptyState } from '@/kondate/components/EmptyState'
import { Button } from '@/kondate/components/ui/button'
import { Skeleton } from '@/kondate/components/ui/skeleton'
import { showUndoToast } from '@/kondate/components/ui/sonner'
import type { ShoppingItem } from '@/kondate/db'
import {
  addNextItem,
  clearCheckedNextItems,
  deleteNextItem,
  loadNextSnapshot,
  pruneOldNextMarks,
  restoreNextItems,
  saveNextSnapshot,
  setNextChecked,
  updateNextItem,
  useManualNextItems,
  useNextMarks,
  useWeeklyItems,
} from '@/kondate/db/nextWeek'
import { useIsOffline } from '@/kondate/db/sync'
import { startOfWeek } from '@/kondate/lib/date'
import {
  buildNextList,
  type NextListItem,
  nextIngredients,
  nextWeekStart,
} from '@/kondate/lib/nextWeekList'
import { useOperatorId } from '@/kondate/lib/operator'
import { sections } from '@/kondate/lib/sections'
import { CategorySection } from './CategorySection'
import { ItemSheet } from './ItemSheet'
import { ShoppingWeekHeader } from './ShoppingWeekHeader'
import { useSettling } from './useSettling'

// 同じ材料でも購入の印は週ごと。週途中の今週分は、過ぎた日の材料を合計する前に除く。
function useIngredients(week: string, from: string) {
  const plan = useWeekPlan(week)
  const ingredients = useMemo(() => {
    if (!plan.data) return null
    const dishes = plan.data.days
      .flatMap((d) => [d.lunch, d.dinner])
      .filter((s) => s.date >= from)
      .flatMap((s) => s.dishes.map((x) => ({ date: s.date, slot: s.slot, recipe: x.recipe })))
    return nextIngredients(dishes, week)
  }, [plan.data, week, from])
  useEffect(() => {
    if (ingredients) saveNextSnapshot(week, ingredients, from)
  }, [week, from, ingredients])
  const pending = plan.isPending && plan.fetchStatus !== 'paused'
  const fallback = ingredients === null && !pending
  return {
    ingredients: fallback ? loadNextSnapshot(week, from) : ingredients,
    pending,
    fallback,
    retry: plan.refetch,
  }
}

type Props = {
  today: string
  current: boolean
  onCurrent: (current: boolean) => void
  pantryKeys: ReadonlySet<string>
  addSlot: HTMLDivElement | null
}

export function NextWeekList({ today, current, onCurrent, pantryKeys, addSlot }: Props) {
  const monday = startOfWeek(today)
  const next = nextWeekStart(today)
  const week = current ? monday : next
  const nowPlan = useIngredients(monday, today)
  const nextPlan = useIngredients(next, next)
  const nowMarks = useNextMarks(monday)
  const nextMarks = useNextMarks(next)
  const manual = useManualNextItems()
  const weekly = useWeeklyItems()
  const household = useHousehold()
  const offline = useIsOffline()
  const { settling, settle } = useSettling()
  const [sheet, setSheet] = useState<{ open: boolean; item: NextListItem | null }>({
    open: false,
    item: null,
  })
  const members = useMemo(
    () => new Map<string, Member>((household.data?.members ?? []).map((m) => [m.id, m])),
    [household.data],
  )
  const operator = useOperatorId(household.data?.members ?? [])
  const ngFoods = household.data?.ngFoods ?? []

  // 表示中の週には左右されない。月曜に切り替わっても今週分の印を残す。
  useEffect(() => {
    void pruneOldNextMarks(next)
  }, [next])

  if (!nowMarks || !nextMarks || !manual || !weekly) {
    return <Skeleton className="h-40" aria-label="読み込み中" />
  }
  const plan = current ? nowPlan : nextPlan
  const nowItems = buildNextList(monday, nowPlan.ingredients ?? [], nowMarks, manual, weekly)
  const items = current
    ? nowItems
    : buildNextList(next, nextPlan.ingredients ?? [], nextMarks, manual, weekly)
  const total = items.length
  const checked = items.filter((i) => i.checked).length
  const allDone = plan.ingredients !== null && total > 0 && checked === total
  const remaining = nowPlan.ingredients === null ? null : nowItems.filter((i) => !i.checked).length
  const name = current ? '今週' : '来週'
  const byId = new Map(items.map((i) => [i.id, i]))
  const manualChecked = items.filter((i) => i.manual && i.checked).length
  const openAdd = () => setSheet({ open: true, item: null })

  async function remove(row: ShoppingItem) {
    const removed = await deleteNextItem(row.id)
    if (removed.length > 0) {
      showUndoToast(`${row.name}を削除しました`, () => void restoreNextItems(removed))
    }
  }

  /** 手で足した品目のうち、買ったものをまとめて消す（毎週のものは次の週にまた並ぶ）。取り消せる */
  async function clearChecked() {
    const { count, undo } = await clearCheckedNextItems(week)
    if (count === 0) return
    showUndoToast(`手動追加の購入済み${count}品を消しました`, () => void undo())
  }

  function toggle(row: ShoppingItem) {
    const item = byId.get(row.id) as NextListItem
    if (item.checked) {
      void setNextChecked(week, item, false, null)
      return
    }
    settle(item.id)
    void setNextChecked(week, item, true, operator)
    showUndoToast(`${item.name}をチェックしました`, () => {
      void setNextChecked(week, item, false, null)
    })
  }

  const rowProps = {
    settling,
    members,
    ngFoods,
    pantryKeys,
    onToggle: toggle,
  }
  const manualRows = items.filter((i) => i.manual)
  const fromMeals = items.filter((i) => !i.manual)

  return (
    <div className="flex flex-col gap-3">
      {addSlot &&
        createPortal(
          <Button className="rounded-full px-4 text-sm" onClick={openAdd}>
            <Plus aria-hidden />
            品目を追加
          </Button>,
          addSlot,
        )}
      <ShoppingWeekHeader
        current={current}
        monday={monday}
        onCurrent={onCurrent}
        remaining={remaining}
        total={plan.pending ? 0 : total}
        checked={checked}
        complete={allDone}
      />
      {plan.pending ? (
        <Skeleton className="h-32" aria-label="献立を読み込み中" />
      ) : (
        <>
          {(offline || plan.fallback) && (
            <div
              role="status"
              className="flex flex-wrap items-center gap-2 rounded-xl bg-muted p-3 text-sm"
            >
              <CloudOff aria-hidden className="size-5" />
              {plan.ingredients === null ? (
                <>
                  {name}
                  の献立を読み込めません。材料がすべて表示されているか、通信が戻ったら確認してください。
                  <Button variant="outline" onClick={() => void plan.retry()}>
                    もう一度読み込む
                  </Button>
                </>
              ) : (
                '最後に読めた献立の材料です。チェックは端末に保存し、つながったら送ります。'
              )}
            </div>
          )}
          {total === 0 && plan.ingredients !== null && (
            <EmptyState
              emoji="🗓️"
              title={
                current
                  ? '今日から日曜の献立にレシピがありません'
                  : '来週の献立に、レシピがまだ入っていません'
              }
              description="献立にレシピを入れると、その材料がここに並びます。ほかに買うものは手で追加できます。"
              action={
                <Button asChild>
                  <Link to={`/plan?week=${week}`}>{name}の献立を決める</Link>
                </Button>
              }
            />
          )}
          {allDone && (
            <div className="flex items-center gap-3 rounded-xl bg-success-soft p-4 font-bold text-success">
              <PartyPopper aria-hidden className="size-6 shrink-0" />
              {name}の買い物は完了です。
            </div>
          )}
          {manualRows.length > 0 && (
            <CategorySection
              key="manual"
              {...rowProps}
              items={manualRows}
              onEdit={(item) => setSheet({ open: true, item: byId.get(item.id) ?? null })}
              onDelete={(item) => void remove(item)}
              showManual
            />
          )}
          {fromMeals.length > 0 && (
            <h3 className="mt-1 flex items-center gap-2">
              <CookingPot aria-hidden className="size-5 text-kondate-strong" />
              {current ? '今日から日曜の献立' : '来週の献立'}
            </h3>
          )}
          {sections.map((s) => {
            const rows = fromMeals.filter((i) => i.section === s.id)
            if (!rows.length) return null
            return <CategorySection key={week + s.id} {...rowProps} sectionId={s.id} items={rows} />
          })}
          {manualChecked > 0 && (
            <Button variant="outline" className="self-start" onClick={() => void clearChecked()}>
              <Trash2 aria-hidden />
              手動追加・毎週の購入済みを消す（{manualChecked}品）
            </Button>
          )}
        </>
      )}
      <ItemSheet
        open={sheet.open}
        item={sheet.item}
        onOpenChange={(open) => setSheet((s) => ({ ...s, open }))}
        onSave={(input, weeklyOn) => {
          if (sheet.item) void updateNextItem(sheet.item.id, week, input, weeklyOn)
          else void addNextItem(input, weeklyOn, week)
        }}
        onDelete={sheet.item ? () => void remove(sheet.item as ShoppingItem) : undefined}
        weeklyOption
        addHint="手動で追加した品は今週分と来週用の両方に表示されます。"
      />
    </div>
  )
}
