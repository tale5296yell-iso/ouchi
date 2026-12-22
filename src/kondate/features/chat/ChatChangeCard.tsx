import {
  BookOpen,
  Check,
  House,
  Pencil,
  ShoppingBasket,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { Link } from 'react-router'

import {
  ApiError,
  type ChatAction,
  type ChatItemChange,
  type Recipe,
  type RecipeInput,
  useDeleteRecipe,
  useHousehold,
  useUpdateRecipe,
} from '@/kondate/api'
import { AllergenBadges } from '@/kondate/components/AllergenBadge'
import { Button } from '@/kondate/components/ui/button'
import { showUndoToast, toast } from '@/kondate/components/ui/sonner'
import {
  deleteItem,
  deletePantryItem,
  getPantryItem,
  getShoppingItem,
  restoreItem,
  restorePantryItem,
  setChecked,
  updateItem,
  updatePantryItem,
} from '@/kondate/db/shopping'
import { describeItemChange } from '@/kondate/lib/chatEdits'
import { useOperatorId } from '@/kondate/lib/operator'
import { cn } from '@/kondate/lib/utils'
import type { LoggedAction } from './useChatLog'

/*
 * AI が出した「変更・削除の案」のカード（家にあるもの・買い物リスト・レシピ）。
 * 何がどう変わるか（「2本 → 1本」「消す」）を1行ずつ見せ、違うものは「×」で外す。
 * 「反映する」を押すまでは何も変わらない（デザイン原則4）。反映のあとは「取り消す」で戻せる
 * （レシピの削除だけは戻せないので、カードに書いておく）。
 */

type ChangeAction = Extract<
  ChatAction,
  { kind: 'pantryChanges' | 'shoppingChanges' | 'recipeChanges' }
>
type LoggedChange = ChangeAction & Pick<LoggedAction, 'status' | 'result'>

export function isChangeAction(a: LoggedAction): a is LoggedChange {
  return a.kind === 'pantryChanges' || a.kind === 'shoppingChanges' || a.kind === 'recipeChanges'
}

const titles: Record<
  ChangeAction['kind'],
  { label: string; icon: typeof House; link: { to: string; label: string } }
> = {
  pantryChanges: {
    label: '家にあるものを変更',
    icon: House,
    link: { to: '/shopping?tab=home', label: '家にあるものを見る' },
  },
  shoppingChanges: {
    label: '買い物リストを変更',
    icon: ShoppingBasket,
    link: { to: '/shopping', label: '買い物リストを見る' },
  },
  recipeChanges: {
    label: 'レシピを変更',
    icon: BookOpen,
    link: { to: '/recipes', label: 'レシピを見る' },
  },
}

/** 何人前が未登録（null）のときは、サーバーが今の値のまま残す（取り消しても未登録には戻らない） */
function toNewRecipe(r: Recipe & { ngMatches?: unknown }): RecipeInput {
  const { id: _id, ngMatches: _ng, ...recipe } = r
  return recipe
}

type Props = {
  action: LoggedChange
  onChange: (update: (a: LoggedChange) => LoggedChange) => void
}

export function ChatChangeCard({ action, onChange }: Props) {
  const [busy, setBusy] = useState(false)
  const household = useHousehold()
  const operator = useOperatorId(household.data?.members ?? [])
  const updateRecipe = useUpdateRecipe()
  const deleteRecipe = useDeleteRecipe()
  const { label, icon: Icon, link } = titles[action.kind]
  const n = action.changes.length
  const open = action.status === 'open'
  const deletesRecipe =
    action.kind === 'recipeChanges' && action.changes.some((c) => c.action === 'delete')

  function removeAt(index: number) {
    onChange((a) => ({ ...a, changes: a.changes.filter((_, i) => i !== index) }) as LoggedChange)
  }

  async function apply() {
    setBusy(true)
    // 取り消しの手順（反映したものだけ）
    const undos: Array<() => Promise<unknown>> = []
    let done = 0
    let skipped = 0
    try {
      if (action.kind === 'pantryChanges') {
        for (const c of action.changes) {
          if (!(await getPantryItem(c.id))) {
            skipped++
            continue
          }
          if (c.action === 'delete') {
            const removed = await deletePantryItem(c.id)
            if (removed) undos.push(() => restorePantryItem(removed))
          } else if (c.after) {
            const { before, after } = c
            await updatePantryItem(c.id, {
              name: after.name,
              quantity: after.quantity ?? 0,
              unit: after.unit,
            })
            undos.push(() =>
              updatePantryItem(c.id, {
                name: before.name,
                quantity: before.quantity ?? 0,
                unit: before.unit,
              }),
            )
          }
          done++
        }
      } else if (action.kind === 'shoppingChanges') {
        for (const c of action.changes) {
          const current = await getShoppingItem(c.id)
          if (!current) {
            skipped++
            continue
          }
          if (c.action === 'delete') {
            const removed = await deleteItem(c.id)
            if (removed) undos.push(() => restoreItem(removed))
          } else if (c.action === 'check' || c.action === 'uncheck') {
            await setChecked(c.id, c.action === 'check', c.action === 'check' ? operator : null)
            undos.push(() => setChecked(c.id, current.checked, current.checkedBy))
          } else if (c.after) {
            const { before, after } = c
            await updateItem(c.id, { name: after.name, quantity: after.quantity, unit: after.unit })
            undos.push(() =>
              updateItem(c.id, { name: before.name, quantity: before.quantity, unit: before.unit }),
            )
          }
          done++
        }
      } else {
        for (const c of action.changes) {
          if (c.action === 'delete') {
            await deleteRecipe.mutateAsync(c.id)
          } else {
            const { before, after } = c
            const saved = await updateRecipe.mutateAsync({
              id: c.id,
              recipe: toNewRecipe(after),
              baseIngredients: before.ingredients,
            })
            undos.push(() =>
              updateRecipe.mutateAsync({
                id: c.id,
                recipe: toNewRecipe(before),
                baseIngredients: saved.ingredients,
              }),
            )
          }
          done++
        }
      }
      const result = `${done}件を反映しました${skipped ? `（${skipped}件は、もう見つかりませんでした）` : ''}`
      onChange((a) => ({ ...a, status: 'applied', result }))
      if (undos.length) {
        showUndoToast(result, () => {
          void (async () => {
            for (const undo of undos.reverse()) await undo()
            toast('元に戻しました')
          })().catch((error) =>
            toast(error instanceof ApiError ? error.message : '元に戻せませんでした'),
          )
        })
      } else {
        toast(result)
      }
    } catch (error) {
      toast(
        error instanceof ApiError ? error.message : '反映できませんでした。もう一度お試しください',
      )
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
        {action.kind === 'recipeChanges'
          ? action.changes.map((c, i) => (
              <ChangeRow
                key={c.id}
                name={c.name}
                kind={c.action === 'delete' ? 'delete' : 'update'}
                open={open}
                onRemove={() => removeAt(i)}
              >
                {c.action === 'delete' ? (
                  <span className="font-bold">「{c.name}」を削除</span>
                ) : (
                  <span className="flex flex-col gap-1">
                    <span className="font-bold">「{c.name}」を書き換え</span>
                    <ul className="list-disc pl-5 text-sm">
                      {c.summary.map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>
                    <AllergenBadges matches={c.after.ngMatches} />
                  </span>
                )}
              </ChangeRow>
            ))
          : action.changes.map((c, i) => (
              <ChangeRow
                key={c.id}
                name={c.name}
                kind={itemKind(c)}
                open={open}
                onRemove={() => removeAt(i)}
              >
                <span className="break-words">{describeItemChange(c)}</span>
              </ChangeRow>
            ))}
      </ul>

      {open && deletesRecipe && (
        <p className="flex items-start gap-2 rounded-md bg-destructive-soft p-3 text-sm font-bold text-destructive">
          <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          レシピの削除は元に戻せません。献立に入っている分は、料理名のメモとして残ります。
        </p>
      )}

      {open ? (
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy || n === 0} onClick={() => void apply()}>
            <Check aria-hidden />
            反映する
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
            {action.result ?? '反映しました'}
          </p>
          <Button asChild variant="outline">
            <Link to={link.to}>{link.label}</Link>
          </Button>
        </div>
      ) : (
        <p className="text-muted-foreground">反映しませんでした</p>
      )}
    </section>
  )
}

type RowKind = 'delete' | 'update' | 'check'

function itemKind(c: ChatItemChange): RowKind {
  if (c.action === 'delete') return 'delete'
  if (c.action === 'check' || c.action === 'uncheck') return 'check'
  return 'update'
}

function ChangeRow({
  name,
  kind,
  open,
  onRemove,
  children,
}: {
  name: string
  kind: RowKind
  open: boolean
  onRemove: () => void
  children: ReactNode
}) {
  const RowIcon = kind === 'delete' ? Trash2 : kind === 'check' ? Check : Pencil
  return (
    <li className="flex min-h-12 items-start gap-2 py-1 pr-1 pl-3">
      <RowIcon
        aria-hidden
        className={cn(
          'mt-3 size-4 shrink-0',
          kind === 'delete' ? 'text-destructive' : 'text-muted-foreground',
        )}
      />
      <div className="min-w-0 flex-1 py-2">{children}</div>
      {open && (
        <Button
          variant="ghost"
          size="icon"
          aria-label={`「${name}」を案から外す`}
          onClick={onRemove}
        >
          <X aria-hidden />
        </Button>
      )}
    </li>
  )
}
