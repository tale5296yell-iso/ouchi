import { CalendarDays, CloudOff, PartyPopper, Plus, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'

import { type Member, useHousehold, useWeekPlan } from '@/kondate/api'
import { EmptyState } from '@/kondate/components/EmptyState'
import { Button } from '@/kondate/components/ui/button'
import { Progress } from '@/kondate/components/ui/progress'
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
import { addDays, dayParts } from '@/kondate/lib/date'
import {
  buildNextList,
  type NextIngredient,
  type NextListItem,
  nextIngredients,
  nextWeekStart,
} from '@/kondate/lib/nextWeekList'
import { useOperatorId } from '@/kondate/lib/operator'
import { sections } from '@/kondate/lib/sections'
import { useToday } from '@/kondate/lib/useToday'
import { AddFab } from './AddFab'
import { CategorySection } from './CategorySection'
import { ItemSheet } from './ItemSheet'
import { useSettling } from './useSettling'

/*
 * 「来週用」の買い物リスト。来週（今日から見た次の月〜日）の献立に入っているレシピの材料が、自動で並ぶ。
 * 献立を変えればすぐ追従し、月曜になると新しい来週の分に入れ替わる（計算は src/lib/nextWeekList.ts）。
 * 献立の材料はチェックだけ（献立から決まるので、手では編集・削除しない）。
 * ほかに来週のために買うものは手で足せる（手動追加）。手で足した品目だけ編集・削除でき、「手動追加」と出す。
 * 手で足した品目は、まだ買っていなければ週が変わっても残る（2026-11-29）。
 * 「毎週入れる」にした品目は「毎週」と出し、買っても次の週にまた並ぶ。削除すると毎週の登録ごと消える（2026-12-13）。
 */

function weekLabel(week: string): string {
  const a = dayParts(week)
  const b = dayParts(addDays(week, 6))
  return `${a.month}/${a.day}（${a.weekday}）〜${b.month}/${b.day}（${b.weekday}）`
}

export function NextWeekList({ pantryKeys }: { pantryKeys: ReadonlySet<string> }) {
  const week = nextWeekStart(useToday())
  const plan = useWeekPlan(week)
  const marks = useNextMarks(week)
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

  // 献立が読めたら材料を計算して写しを置く。読めないとき（オフラインの店など）は写しを使う
  const ingredients: NextIngredient[] | null = useMemo(() => {
    if (plan.data) {
      // 1つの枠に最大4品。どの料理の材料も集める
      const dishes = plan.data.days
        .flatMap((d) => [d.lunch, d.dinner])
        .flatMap((s) => s.dishes.map((x) => ({ date: s.date, slot: s.slot, recipe: x.recipe })))
      return nextIngredients(dishes, week)
    }
    return plan.isError ? loadNextSnapshot(week) : null
  }, [plan.data, plan.isError, week])

  useEffect(() => {
    if (plan.data && ingredients) saveNextSnapshot(week, ingredients)
  }, [plan.data, ingredients, week])

  // 週が変わったら、前の週の印を片付ける
  useEffect(() => {
    void pruneOldNextMarks(week)
  }, [week])

  if (!marks || !manual || !weekly || (!ingredients && !plan.isError)) {
    return (
      <div aria-busy="true" className="flex flex-col gap-3">
        <span className="sr-only">読み込み中</span>
        <Skeleton className="h-24" />
        <Skeleton className="h-40" />
      </div>
    )
  }

  const items = buildNextList(week, ingredients ?? [], marks, manual, weekly)
  const total = items.length
  const checked = items.filter((i) => i.checked).length
  const allDone = total > 0 && checked === total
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

  return (
    <div className="flex flex-col gap-4">
      {offline && (
        <p
          role="status"
          className="flex items-start gap-2 rounded-md bg-muted p-3 text-muted-foreground"
        >
          <CloudOff aria-hidden className="mt-0.5 size-5 shrink-0" />
          オフラインです。最後に読めた献立の材料を出しています。チェックはこの端末に保存し、つながったら送ります。
        </p>
      )}

      <div className="flex flex-col gap-3 rounded-lg border bg-card p-4 shadow-sm dark:shadow-none">
        <p className="flex items-center gap-2 font-bold">
          <CalendarDays aria-hidden className="size-5 shrink-0" />
          来週 {weekLabel(week)} の献立の材料
        </p>
        <p className="text-sm text-muted-foreground">
          献立のレシピの材料が自動で並び、月曜に新しい来週の分へ入れ替わります。ほかに買うものは手で追加できます。毎週買うものは、追加のときに「毎週入れる」をオンにします。
        </p>
        {total > 0 && (
          <>
            <div className="flex items-baseline justify-between">
              <p className="font-bold">{allDone ? '全部そろいました' : 'チェック済み'}</p>
              <p className="tabular-nums">
                <span className="text-2xl font-bold">{checked}</span>
                <span className="text-muted-foreground"> / {total} 品</span>
              </p>
            </div>
            <Progress
              value={Math.round((checked / total) * 100)}
              aria-label={`来週用の買い物の進み具合 ${checked} / ${total} 品`}
            />
            {manualChecked > 0 && (
              <Button variant="outline" className="self-start" onClick={() => void clearChecked()}>
                <Trash2 aria-hidden />
                手動追加の購入済みを消す（{manualChecked}品）
              </Button>
            )}
          </>
        )}
      </div>

      {total === 0 ? (
        <EmptyState
          emoji="🗓️"
          title="来週の献立に、レシピがまだ入っていません"
          description="来週の献立にレシピを入れると、その材料がここに並びます。ほかに買うものは手で追加できます。"
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button asChild>
                <Link to={`/plan?week=${week}`}>来週の献立を決める</Link>
              </Button>
              <Button variant="outline" onClick={openAdd}>
                <Plus aria-hidden />
                品目を追加
              </Button>
            </div>
          }
        />
      ) : (
        <>
          {allDone && (
            <div className="flex items-center gap-3 rounded-lg border-2 border-success bg-success-soft p-4 text-success">
              <PartyPopper aria-hidden className="size-6 shrink-0" />
              <p className="font-bold">お疲れさまでした。来週の材料は全部そろいました。</p>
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
                onEdit={(item) => setSheet({ open: true, item: byId.get(item.id) ?? null })}
                onDelete={(item) => void remove(item)}
                canEdit={(item) => item.manual}
                showManual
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
        onSave={(input, weeklyOn) => {
          if (sheet.item) void updateNextItem(sheet.item.id, week, input, weeklyOn)
          else void addNextItem(input, weeklyOn)
        }}
        onDelete={sheet.item ? () => void remove(sheet.item as ShoppingItem) : undefined}
        weeklyOption
        addHint="来週の献立の材料のほかに、来週のために買うものを追加します。"
      />
    </div>
  )
}
