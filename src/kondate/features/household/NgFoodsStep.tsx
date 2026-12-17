import { Check, Plus, Search, TriangleAlert, X } from 'lucide-react'
import { useId, useState } from 'react'

import type { NgFood, NgSeverity } from '@/kondate/api'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/kondate/components/ui/alert-dialog'
import { Badge } from '@/kondate/components/ui/badge'
import { Button } from '@/kondate/components/ui/button'
import { Input } from '@/kondate/components/ui/input'
import {
  findFoodEntry,
  foodCategories,
  looksLikeVagueGroup,
  membersSummary,
  normalizeFoodName,
  searchFoods,
} from '@/kondate/lib/foodCatalog'
import { newId } from '@/kondate/lib/id'
import { cn } from '@/kondate/lib/utils'

/*
 * NG 食材の入力部品（旧 kondate-ui の HouseholdFields から、NG の部分だけ）。初回設定と設定画面の両方で使う。
 * 家族構成・色はおうちの「暮らし」で扱うので持ち込まない
 */

/* ---------- ステップ2: 食べられないもの ---------- */

export function NgFoodsStep({
  ngFoods,
  onChange,
  noNgConfirmed,
  onConfirmNone,
  confirmRemove = false,
}: {
  ngFoods: NgFood[]
  onChange: (n: NgFood[]) => void
  noNgConfirmed: boolean
  onConfirmNone: (v: boolean) => void
  /** 保存済みの設定を編集するときは、削除の前に確認する（プラン「Undo の範囲」: NG食材の削除は確認ダイアログ） */
  confirmRemove?: boolean
}) {
  const [name, setName] = useState('')
  const [removing, setRemoving] = useState<NgFood | null>(null)
  const [severity, setSeverity] = useState<NgSeverity>('allergy')
  const inputId = useId()
  const hintId = useId()
  const noneId = useId()

  const isRegistered = (n: string) =>
    ngFoods.some((x) => normalizeFoodName(x.name) === normalizeFoodName(n))

  function addName(raw: string) {
    const trimmed = raw.trim()
    if (!trimmed || isRegistered(trimmed)) return false
    onChange([...ngFoods, { id: newId('ng'), name: trimmed, severity }])
    onConfirmNone(false)
    return true
  }

  function add() {
    if (addName(name)) setName('')
  }

  const severities: Array<[NgSeverity, string, string]> = [
    ['allergy', 'アレルギー', '献立に入れられないようにします'],
    ['dislike', '苦手', '注意として表示します'],
  ]

  return (
    <>
      <p className="text-muted-foreground">
        アレルギーの食材は、献立に入れようとすると止めます。苦手なものは注意として表示します。
      </p>

      {ngFoods.length > 0 && (
        <section aria-label="登録したNG食材" className="flex flex-col gap-2">
          <p className="font-bold">登録した食材（{ngFoods.length}件）</p>
          <ul className="flex flex-col gap-2">
            {ngFoods.map((n) => (
              <li
                key={n.id}
                className="flex min-h-12 items-center justify-between gap-2 rounded-md border bg-card pl-4"
              >
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-bold">{n.name}</span>
                  {n.severity === 'allergy' ? (
                    <Badge variant="destructive">
                      <TriangleAlert aria-hidden />
                      アレルギー
                    </Badge>
                  ) : (
                    <Badge variant="caution">苦手</Badge>
                  )}
                </span>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`${n.name}を削除`}
                  onClick={() =>
                    confirmRemove ? setRemoving(n) : onChange(ngFoods.filter((x) => x.id !== n.id))
                  }
                >
                  <X />
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {/* 避ける度合いを先に決めてから、一覧で選ぶか、名前を入れる */}
      <fieldset className="grid grid-cols-2 gap-2">
        <legend className="mb-2 text-sm font-bold">どのくらい避けるか（先に選びます）</legend>
        {severities.map(([value, label, hint]) => (
          <button
            key={value}
            type="button"
            aria-pressed={severity === value}
            onClick={() => setSeverity(value)}
            className={cn(
              'flex min-h-16 flex-col items-start justify-center rounded-md border px-3 py-2 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
              severity === value ? 'border-primary bg-accent' : 'border-input bg-card',
            )}
          >
            <span className="flex items-center gap-1 font-bold">
              {severity === value && <Check aria-hidden className="size-4" />}
              {value === 'allergy' && <TriangleAlert aria-hidden className="size-4" />}
              {label}
            </span>
            <span className="text-sm text-muted-foreground">{hint}</span>
          </button>
        ))}
      </fieldset>

      <NgFoodPicker ngFoods={ngFoods} severity={severity} onPick={addName} />

      <form
        className="flex flex-col gap-3 rounded-lg border bg-card p-4"
        onSubmit={(e) => {
          e.preventDefault()
          add()
        }}
      >
        <p className="font-bold">一覧にないものを入力</p>
        <label htmlFor={inputId} className="text-sm font-bold">
          食材の名前
        </label>
        <Input
          id={inputId}
          value={name}
          maxLength={20}
          placeholder="例: パクチー、くじら"
          aria-describedby={name.trim() ? hintId : undefined}
          onChange={(e) => setName(e.target.value)}
        />
        {name.trim() && <FreeInputHint id={hintId} name={name.trim()} />}
        <Button type="submit" variant="secondary" disabled={!name.trim()}>
          <Plus aria-hidden />
          追加する
        </Button>
      </form>
      {ngFoods.length === 0 && (
        <label
          htmlFor={noneId}
          className="flex min-h-12 cursor-pointer items-center gap-3 rounded-md border bg-card px-4 py-2"
        >
          <input
            id={noneId}
            type="checkbox"
            checked={noNgConfirmed}
            onChange={(e) => onConfirmNone(e.target.checked)}
            className="size-6 shrink-0 accent-primary"
          />
          <span>食べられないものはありません</span>
        </label>
      )}
      <AlertDialog open={removing !== null} onOpenChange={(o) => !o && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogTitle>「{removing?.name}」を外しますか？</AlertDialogTitle>
          <AlertDialogDescription>
            {removing?.severity === 'allergy'
              ? '外すと、この食材を含む料理にアレルギーの警告が出なくなり、献立にそのまま入れられるようになります。'
              : '外すと、この食材を含む料理に「苦手」の表示が出なくなります。'}
          </AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogAction
              variant="outline"
              className="text-destructive"
              onClick={() => {
                if (removing) onChange(ngFoods.filter((x) => x.id !== removing.id))
                setRemoving(null)
              }}
            >
              外す
            </AlertDialogAction>
            <AlertDialogCancel
              autoFocus
              className="border-transparent bg-primary text-primary-foreground hover:bg-primary/90"
            >
              外さない
            </AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

/*
 * 一覧から選ぶ（食材の辞書 src/lib/foodCatalog.ts）。分類で絞るか、名前で探す。
 * 選んだ食材は、いま選んでいる「どのくらい避けるか」で登録する。登録済みのものは印で示す。
 */
function NgFoodPicker({
  ngFoods,
  severity,
  onPick,
}: {
  ngFoods: NgFood[]
  severity: NgSeverity
  onPick: (name: string) => void
}) {
  const [query, setQuery] = useState('')
  const [categoryId, setCategoryId] = useState(foodCategories[0].id)
  const searchId = useId()
  const headingId = useId()
  const registered = new Map(ngFoods.map((n) => [normalizeFoodName(n.name), n]))
  const searching = query.trim().length > 0
  const category = foodCategories.find((c) => c.id === categoryId) ?? foodCategories[0]
  const items = searching ? searchFoods(query) : category.items
  const severityLabel = severity === 'allergy' ? 'アレルギー' : '苦手'

  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col gap-3 rounded-lg border bg-card p-4"
    >
      <p id={headingId} className="font-bold">
        一覧から選ぶ
      </p>
      <label htmlFor={searchId} className="text-sm font-bold">
        一覧から探す
      </label>
      <div className="relative">
        <Search
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          id={searchId}
          type="search"
          value={query}
          placeholder="例: きのこ、海老、パクチー"
          className="pl-10"
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {!searching && (
        <fieldset className="flex flex-wrap gap-2">
          <legend className="sr-only">分類</legend>
          {foodCategories.map((c) => (
            <button
              key={c.id}
              type="button"
              aria-pressed={c.id === categoryId}
              onClick={() => setCategoryId(c.id)}
              className={cn(
                'flex min-h-12 items-center gap-1 rounded-full border px-4 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                c.id === categoryId ? 'border-primary bg-accent font-bold' : 'border-input bg-card',
              )}
            >
              {c.id === categoryId && <Check aria-hidden className="size-4" />}
              {c.label}
            </button>
          ))}
        </fieldset>
      )}

      <p className="text-sm text-muted-foreground">
        {searching
          ? `「${query.trim()}」の検索結果（${items.length}件）`
          : (category.hint ?? category.label)}
        。押すと「{severityLabel}」で登録します。
      </p>

      {searching && items.length === 0 ? (
        <p>一覧にありません。下の「一覧にないものを入力」から登録できます。</p>
      ) : (
        <ul className="flex flex-wrap gap-2" aria-label={searching ? '検索結果' : category.label}>
          {items.map((e) => {
            const done = registered.get(normalizeFoodName(e.name))
            const summary = membersSummary(e)
            return (
              <li key={e.name}>
                <button
                  type="button"
                  aria-pressed={Boolean(done)}
                  onClick={() => !done && onPick(e.name)}
                  className={cn(
                    'flex min-h-12 min-w-12 flex-col items-start justify-center rounded-md border px-3 py-1.5 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                    done ? 'border-primary bg-accent' : 'border-input bg-card',
                  )}
                >
                  <span className="flex items-center gap-1 font-bold">
                    {done && <Check aria-hidden className="size-4" />}
                    {e.name}
                  </span>
                  {summary && <span className="text-sm text-muted-foreground">{summary}</span>}
                  {done && (
                    <span className="text-sm">
                      {done.severity === 'allergy' ? 'アレルギーで登録済み' : '苦手で登録済み'}
                    </span>
                  )}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

/** 自由入力の名前が、どう照合されるかの説明 */
function FreeInputHint({ id, name }: { id: string; name: string }) {
  const entry = findFoodEntry(name)
  if (entry) {
    const summary = membersSummary(entry, 4)
    return (
      <p id={id} role="status" className="text-sm text-muted-foreground">
        一覧の「{entry.name}」と同じものとして照合します
        {summary ? `（${summary}）` : '（別の書き方にも当たります）'}。
      </p>
    )
  }
  if (looksLikeVagueGroup(name)) {
    return (
      <p
        id={id}
        role="status"
        className="flex items-start gap-2 rounded-md bg-caution p-2 text-sm font-bold text-caution-foreground"
      >
        <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />「{name}
        」のような大まかな言葉は、材料の名前にそのまま含まれないと警告が出ません。一覧の「まとめて」から選ぶか、具体的な食材の名前で登録してください。
      </p>
    )
  }
  return (
    <p id={id} role="status" className="text-sm text-muted-foreground">
      一覧にない名前です。材料の名前に「{name}」が含まれるときに当てます。
    </p>
  )
}
