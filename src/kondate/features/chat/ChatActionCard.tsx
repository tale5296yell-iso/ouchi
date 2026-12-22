import {
  BookOpen,
  CalendarDays,
  Check,
  Clock,
  House,
  ShoppingBasket,
  TriangleAlert,
  Users,
  X,
} from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { Link } from 'react-router'

import {
  api,
  type ChatAction,
  type MealChange,
  useApplyMealChanges,
  useSaveRecipe,
} from '@/kondate/api'
import { AllergenBadges } from '@/kondate/components/AllergenBadge'
import { Button } from '@/kondate/components/ui/button'
import { showUndoToast, toast } from '@/kondate/components/ui/sonner'
import { addPantryItems, addShoppingItems } from '@/kondate/db/shopping'
import { slotName } from '@/kondate/features/plan/usePlanActions'
import { formatQuantity } from '@/kondate/features/shopping/ShoppingRow'
import { aisles, ingredientAisle } from '@/kondate/lib/aisles'
import { hasAllergy } from '@/kondate/lib/allergen'
import { startOfWeek } from '@/kondate/lib/date'
import { applyChatMeals } from '@/kondate/lib/planSlots'
import { sectionById } from '@/kondate/lib/sections'
import { servingsLabel } from '@/kondate/lib/servings'
import { cn } from '@/kondate/lib/utils'
import { ChatChangeCard, isChangeAction } from './ChatChangeCard'
import type { LoggedAction } from './useChatLog'

/** 追加の案（変更・削除の案は ChatChangeCard） */
type AddAction = Extract<ChatAction, { kind: 'pantry' | 'shopping' | 'meals' | 'recipes' }>
type LoggedAdd = AddAction & Pick<LoggedAction, 'status' | 'result'>

/*
 * AI が出した「登録の案」1つ分のカード。種類ごとに1枚。
 * 品目は1つずつ「外す」ことができ、「登録する」を押すまでは何も変わらない（デザイン原則4）。
 * アレルギーに当たる料理は、サーバーで案から外しているが、ここでも登録しない（デザイン原則1）。
 */

const titles: Record<AddAction['kind'], { label: string; icon: typeof House }> = {
  pantry: { label: '家にあるものに追加', icon: House },
  shopping: { label: '買い物リストに追加', icon: ShoppingBasket },
  meals: { label: '献立に入れる', icon: CalendarDays },
  recipes: { label: 'レシピを追加', icon: BookOpen },
}

function count(a: AddAction): number {
  switch (a.kind) {
    case 'pantry':
    case 'shopping':
      return a.items.length
    case 'meals':
      return a.meals.length
    case 'recipes':
      return a.recipes.length
  }
}

/** 品目を1つ外した案を返す */
function without(a: LoggedAdd, index: number): LoggedAdd {
  switch (a.kind) {
    case 'pantry':
    case 'shopping':
      return { ...a, items: a.items.filter((_, i) => i !== index) }
    case 'meals':
      return { ...a, meals: a.meals.filter((_, i) => i !== index) }
    case 'recipes':
      return { ...a, recipes: a.recipes.filter((_, i) => i !== index) }
  }
}

function placeLink(a: AddAction): { to: string; label: string } {
  switch (a.kind) {
    case 'pantry':
      return { to: '/shopping?tab=home', label: '家にあるものを見る' }
    case 'shopping':
      return { to: '/shopping', label: '買い物リストを見る' }
    case 'meals':
      return { to: `/plan?week=${startOfWeek(a.meals[0]?.date ?? '')}`, label: '献立を見る' }
    case 'recipes':
      return { to: '/recipes', label: 'レシピを見る' }
  }
}

type Props = {
  action: LoggedAction
  onChange: (update: (a: LoggedAction) => LoggedAction) => void
}

export function ChatActionCard({ action, onChange }: Props) {
  if (isChangeAction(action)) {
    return (
      <ChatChangeCard
        action={action}
        onChange={(update) => onChange((a) => (isChangeAction(a) ? update(a) : a))}
      />
    )
  }
  return (
    <AddCard
      action={action as LoggedAdd}
      onChange={(update) => onChange((a) => (isChangeAction(a) ? a : update(a as LoggedAdd)))}
    />
  )
}

function AddCard({
  action,
  onChange,
}: {
  action: LoggedAdd
  onChange: (update: (a: LoggedAdd) => LoggedAdd) => void
}) {
  const [busy, setBusy] = useState(false)
  const applyMeals = useApplyMealChanges()
  const saveRecipe = useSaveRecipe()
  const { label, icon: Icon } = titles[action.kind]
  const n = count(action)
  const open = action.status === 'open'

  async function apply() {
    setBusy(true)
    try {
      let result = ''
      switch (action.kind) {
        case 'pantry': {
          const r = await addPantryItems(action.items)
          result = `家にあるものに${r.added}件追加${r.updated ? `・${r.updated}件の数を更新` : ''}しました`
          break
        }
        case 'shopping': {
          const r = await addShoppingItems(
            action.items.map(({ aisle, ...i }) => ({ ...i, section: aisle ?? i.section })),
          )
          result = `買い物リストに${r.added}件追加しました${r.skipped ? `（${r.skipped}件はすでにリストにあります）` : ''}`
          break
        }
        case 'meals': {
          // 足す案はアレルギーに当たるものを入れない。外す案はそのまま
          const meals = action.meals.filter(
            (m) => m.action === 'remove' || !hasAllergy(m.ngMatches),
          )
          // 反映する時点の献立に当てる（案を作ったあとに、家族が献立を変えているかもしれないので）
          const weeks = [...new Set(meals.map((m) => startOfWeek(m.date)))]
          const plans = await Promise.all(weeks.map((w) => api.getWeekPlan(w)))
          const slots = plans.flatMap((w) => w.days.flatMap((d) => [d.lunch, d.dinner]))
          const changes: MealChange[] = []
          const skipped: string[] = []
          for (const key of new Set(meals.map((m) => `${m.date}|${m.slot}`))) {
            const slot = slots.find((x) => `${x.date}|${x.slot}` === key)
            if (!slot) continue
            const current = slot.dishes.map((d) => ({
              recipeId: d.entry.recipeId,
              freeText: d.entry.freeText,
              title: d.recipe?.name ?? d.entry.freeText ?? '',
            }))
            const r = applyChatMeals(
              current,
              meals.filter((m) => `${m.date}|${m.slot}` === key),
            )
            skipped.push(...r.skipped)
            // 読んだ枠の中身（base）を付ける。送るまでに家族が変えていたら、上書きせず断られる
            changes.push({
              date: slot.date,
              slot: slot.slot,
              dishes: r.dishes,
              base: current.map(({ title: _t, ...d }) => d),
            })
          }
          const { previous } = await applyMeals.mutateAsync(changes)
          const added = meals.filter((m) => m.action !== 'remove').length - skipped.length
          const removed = meals.filter((m) => m.action === 'remove').length
          result = [
            added > 0 && `献立に${added}品入れました`,
            removed > 0 && `${removed}品外しました`,
          ]
            .filter(Boolean)
            .join('・')
          if (skipped.length > 0) {
            result += `（${skipped.join('・')}は、枠がいっぱい（4品）なので入れていません）`
          }
          showUndoToast(result || '献立は変わりませんでした', () => {
            void applyMeals.mutateAsync(previous).then(() => toast('献立を元に戻しました'))
          })
          break
        }
        case 'recipes': {
          for (const { id: _id, ngMatches: _ng, ...recipe } of action.recipes) {
            await saveRecipe.mutateAsync(recipe)
          }
          result = `レシピを${action.recipes.length}件登録しました`
          break
        }
      }
      onChange((a) => ({ ...a, status: 'applied', result }))
      if (action.kind !== 'meals') toast(result)
    } catch {
      toast('登録できませんでした。もう一度お試しください')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section
      aria-label={`案: ${label}`}
      className={cn(
        'flex flex-col gap-3 rounded-lg border bg-card p-4 shadow-sm dark:shadow-none',
        !open && 'shadow-none',
      )}
    >
      <h3 className="flex items-center gap-2 font-bold">
        <Icon aria-hidden className="size-5 text-primary" />
        {label}（{n}件）
        {open && (
          <span className="ml-auto rounded-full bg-muted px-2 py-0.5 text-sm font-bold text-muted-foreground">
            案
          </span>
        )}
      </h3>

      <ul className="flex flex-col divide-y rounded-md border">
        {rows(action).map((row, i) => (
          <li key={row.key} className="flex min-h-12 items-start gap-2 py-1 pr-1 pl-3">
            <div className="min-w-0 flex-1 py-2">{row.body}</div>
            {open && (
              <Button
                variant="ghost"
                size="icon"
                aria-label={`「${row.name}」を案から外す`}
                onClick={() => onChange((a) => without(a, i))}
              >
                <X aria-hidden />
              </Button>
            )}
          </li>
        ))}
      </ul>

      {open ? (
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy || n === 0} onClick={() => void apply()}>
            <Check aria-hidden />
            登録する
          </Button>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => onChange((a) => ({ ...a, status: 'dismissed' }))}
          >
            やめる
          </Button>
        </div>
      ) : action.status === 'applied' ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="flex min-h-12 items-center gap-2 font-bold text-success">
            <Check aria-hidden className="size-5" />
            {action.result ?? '登録しました'}
          </p>
          <Button asChild variant="outline">
            <Link to={placeLink(action).to}>{placeLink(action).label}</Link>
          </Button>
        </div>
      ) : (
        <p className="text-muted-foreground">登録しませんでした</p>
      )}
    </section>
  )
}

type Row = { key: string; name: string; body: ReactNode }

function rows(a: AddAction): Row[] {
  switch (a.kind) {
    case 'pantry':
    case 'shopping':
      return a.items.map((item) => {
        const qty = formatQuantity(item)
        return {
          key: item.name,
          name: item.name,
          body: (
            <span className="flex items-center gap-2">
              <span aria-hidden>
                {a.kind === 'pantry'
                  ? sectionById[item.section].emoji
                  : aisles[ingredientAisle(item)].emoji}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="break-words">{item.name}</span>
                {item.forRecipes && item.forRecipes.length > 0 && (
                  <span className="text-sm text-muted-foreground">
                    {item.forRecipes.join('・')}
                  </span>
                )}
              </span>
              {qty && <span className="tabular-nums text-muted-foreground">{qty}</span>}
            </span>
          ),
        }
      })
    case 'meals':
      return a.meals.map((m) => ({
        key: `${m.date}|${m.slot}|${m.action ?? 'add'}|${m.title}`,
        name: m.title,
        body: (
          <span className="flex flex-col gap-1">
            <span className="text-sm text-muted-foreground">{slotName(m.date, m.slot)}</span>
            <span className="font-bold break-words">{m.title}</span>
            <span className="text-sm text-muted-foreground">
              {m.action === 'remove' ? 'この枠から外します' : 'この枠に足します'}
            </span>
            {hasAllergy(m.ngMatches) && (
              <span className="flex items-center gap-1 font-bold text-destructive">
                <TriangleAlert aria-hidden className="size-4" />
                アレルギーに当たるので登録しません
              </span>
            )}
            <AllergenBadges matches={m.ngMatches} />
          </span>
        ),
      }))
    case 'recipes':
      return a.recipes.map((r) => ({
        key: r.id,
        name: r.name,
        body: (
          <span className="flex flex-col gap-1">
            <span className="flex items-start gap-2">
              <span aria-hidden className="text-2xl leading-none">
                {r.emoji}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-bold break-words">{r.name}</span>
                <span className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
                  <span className="flex items-center gap-1">
                    <Clock aria-hidden className="size-4" />
                    <span className="tabular-nums">{r.minutes}分</span>
                  </span>
                  <span className="flex items-center gap-1">
                    <Users aria-hidden className="size-4" />
                    {servingsLabel(r.servings)}
                  </span>
                  {r.tags.length > 0 && <span>{r.tags.join('・')}</span>}
                </span>
              </span>
            </span>
            <span className="text-sm">材料: {r.ingredients.map((i) => i.name).join('、')}</span>
            {r.steps && r.steps.length > 0 && (
              <details className="text-sm">
                <summary className="flex min-h-12 cursor-pointer items-center font-bold">
                  作り方（{r.steps.length}手順）
                </summary>
                <ol className="list-decimal pl-5">
                  {r.steps.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ol>
                {r.kidsNote && <p className="mt-1">取り分け: {r.kidsNote}</p>}
              </details>
            )}
            <AllergenBadges matches={r.ngMatches} />
          </span>
        ),
      }))
  }
}
