import { ArrowUpDown, Check, Search, SlidersHorizontal, Star, X } from 'lucide-react'
import { useCallback, useId, useState } from 'react'

import type { RecipeWithNg } from '@/kondate/api'
import { Button } from '@/kondate/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/kondate/components/ui/dropdown-menu'
import { Input } from '@/kondate/components/ui/input'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/kondate/components/ui/sheet'
import {
  emptyFilter,
  filterCount,
  minuteOptions,
  type RecipeFilter,
  type RecipeSort,
  sortLabels,
} from '@/kondate/lib/recipeFilter'
import { FAVORITE_TAG, presetTags, tagGroups } from '@/kondate/lib/recipeTags'
import { readJson, writeJson } from '@/kondate/lib/storage'
import { cn } from '@/kondate/lib/utils'

/*
 * レシピの探し方の部品（レシピタブと、献立の「＋決める」で共通。計算は src/lib/recipeFilter.ts）。
 * 上に検索欄、その下に「★お気に入り」「絞り込み」「並び替え」の3つのボタン。
 * 絞り込みはシートで開き、タグを種類ごとに折り返して全部見せる（横スクロールにしない）。
 * 選んでいる条件は検索欄の下に「×」つきで並べ、1つずつ外せる。
 */

const SORT_KEY = 'kondate:recipe-sort'
const sorts = Object.keys(sortLabels) as RecipeSort[]

export function useRecipeSearch() {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<RecipeFilter>(emptyFilter)
  const [sort, setSortState] = useState<RecipeSort>(() => {
    const saved = readJson<RecipeSort>(SORT_KEY)
    return saved && sorts.includes(saved) ? saved : 'popular'
  })
  const setSort = (s: RecipeSort) => {
    setSortState(s)
    writeJson(SORT_KEY, s)
  }
  const reset = useCallback(() => {
    setQuery('')
    setFilter(emptyFilter)
  }, [])
  return { query, setQuery, filter, setFilter, sort, setSort, reset }
}

export type RecipeSearchState = ReturnType<typeof useRecipeSearch>

/**
 * 3つのボタン（スマホの幅で3つ並べても1行に収まるよう、文字を少し小さく）。
 * 文字を大きくしている端末では、はみ出さずに折り返す
 */
const toolClass = 'h-auto min-h-12 min-w-0 flex-wrap gap-1 px-1 py-1 text-sm leading-tight'

const chipClass = (on: boolean) =>
  cn(
    'flex min-h-12 items-center justify-center gap-1 rounded-full border px-4 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
    on ? 'border-primary bg-accent font-bold' : 'border-input bg-card',
  )

export function RecipeSearchControls({
  state,
  recipes,
  resultCount,
  trailing,
}: {
  state: RecipeSearchState
  /** 絞り込みの「その他のタグ」と、件数の計算に使う */
  recipes: RecipeWithNg[]
  resultCount: number
  /** 件数の行の右に置くもの（レシピタブの「レシピを取り込む」） */
  trailing?: React.ReactNode
}) {
  const { query, setQuery, filter, setFilter, sort, setSort } = state
  const [sheetOpen, setSheetOpen] = useState(false)
  const searchId = useId()
  const count = filterCount(filter)

  const active: Array<{ key: string; label: string; clear: () => void }> = [
    ...filter.tags.map((t) => ({
      key: `tag-${t}`,
      label: t,
      clear: () => setFilter({ ...filter, tags: filter.tags.filter((x) => x !== t) }),
    })),
    ...(filter.maxMinutes !== null
      ? [
          {
            key: 'minutes',
            label: `${filter.maxMinutes}分以内`,
            clear: () => setFilter({ ...filter, maxMinutes: null }),
          },
        ]
      : []),
    ...(filter.excludeNg
      ? [
          {
            key: 'ng',
            label: '食べられないものを除く',
            clear: () => setFilter({ ...filter, excludeNg: false }),
          },
        ]
      : []),
  ]

  return (
    <div className="flex flex-col gap-3">
      <div className="relative">
        <Search
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-muted-foreground"
        />
        <label htmlFor={searchId} className="sr-only">
          レシピを探す
        </label>
        <Input
          id={searchId}
          type="search"
          placeholder="料理名・材料・タグで探す"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="pl-10"
        />
      </div>

      <div className="grid grid-cols-3 gap-2">
        <Button
          variant="outline"
          aria-pressed={filter.favorite}
          onClick={() => setFilter({ ...filter, favorite: !filter.favorite })}
          className={cn(toolClass, filter.favorite && 'border-primary bg-accent font-bold')}
        >
          <Star aria-hidden className={cn(filter.favorite && 'fill-current text-primary')} />
          お気に入り
        </Button>
        <Button
          variant="outline"
          onClick={() => setSheetOpen(true)}
          className={cn(toolClass, count > 0 && 'border-primary bg-accent font-bold')}
          aria-label={count > 0 ? `絞り込み（${count}件の条件）` : '絞り込み'}
        >
          <SlidersHorizontal aria-hidden />
          絞り込み
          {count > 0 && (
            <span className="rounded-full bg-primary px-1.5 text-sm text-primary-foreground tabular-nums">
              {count}
            </span>
          )}
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              className={toolClass}
              aria-label={`並び替え（いまは${sortLabels[sort]}）`}
            >
              <ArrowUpDown aria-hidden />
              並び替え
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {sorts.map((s) => (
              <DropdownMenuItem
                key={s}
                onSelect={() => setSort(s)}
                aria-checked={s === sort}
                className={cn(s === sort && 'font-bold')}
              >
                <Check aria-hidden className={cn(s !== sort && 'invisible')} />
                {sortLabels[s]}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <p className="text-sm text-muted-foreground" aria-live="polite">
          <span className="tabular-nums">{resultCount}</span>件・{sortLabels[sort]}
        </p>
        {trailing}
      </div>

      {active.length > 0 && (
        <ul aria-label="選んでいる条件" className="flex flex-wrap items-center gap-2">
          {active.map((a) => (
            <li key={a.key}>
              <button
                type="button"
                onClick={a.clear}
                aria-label={`「${a.label}」の条件を外す`}
                className="flex min-h-12 items-center gap-1 rounded-full border border-primary bg-accent pr-3 pl-4 font-bold outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                {a.label}
                <X aria-hidden className="size-4" />
              </button>
            </li>
          ))}
          <li>
            <Button
              variant="ghost"
              onClick={() => setFilter({ ...emptyFilter, favorite: filter.favorite })}
            >
              すべて外す
            </Button>
          </li>
        </ul>
      )}

      <FilterSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        filter={filter}
        setFilter={setFilter}
        recipes={recipes}
        resultCount={resultCount}
      />
    </div>
  )
}

function FilterSheet({
  open,
  onOpenChange,
  filter,
  setFilter,
  recipes,
  resultCount,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  filter: RecipeFilter
  setFilter: (f: RecipeFilter) => void
  recipes: RecipeWithNg[]
  resultCount: number
}) {
  // 決まったタグにない、家族が足したタグ
  const others = [
    ...new Set(
      recipes.flatMap((r) => r.tags).filter((t) => t !== FAVORITE_TAG && !presetTags.includes(t)),
    ),
  ]
  const groups = [...tagGroups, ...(others.length > 0 ? [{ label: 'その他', tags: others }] : [])]
  const toggleTag = (t: string) =>
    setFilter({
      ...filter,
      tags: filter.tags.includes(t) ? filter.tags.filter((x) => x !== t) : [...filter.tags, t],
    })

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="max-h-[90dvh]">
        <SheetHeader>
          <SheetTitle>絞り込み</SheetTitle>
          <SheetDescription>
            選んだ条件にすべて合うレシピを出します。タグは複数選べます。
          </SheetDescription>
        </SheetHeader>

        <div className="-mx-4 flex flex-1 flex-col gap-5 overflow-y-auto px-4 pb-2">
          {groups.map((g) => (
            <fieldset key={g.label} className="flex flex-col gap-2">
              <legend className="mb-2 font-bold">{g.label}</legend>
              <div className="flex flex-wrap gap-2">
                {g.tags.map((t) => (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={filter.tags.includes(t)}
                    onClick={() => toggleTag(t)}
                    className={chipClass(filter.tags.includes(t))}
                  >
                    {filter.tags.includes(t) && <Check aria-hidden className="size-4" />}
                    {t}
                  </button>
                ))}
              </div>
            </fieldset>
          ))}

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 font-bold">調理時間</legend>
            <div className="flex flex-wrap gap-2">
              {[...minuteOptions, null].map((m) => (
                <button
                  key={m ?? 'any'}
                  type="button"
                  aria-pressed={filter.maxMinutes === m}
                  onClick={() => setFilter({ ...filter, maxMinutes: m })}
                  className={chipClass(filter.maxMinutes === m)}
                >
                  {filter.maxMinutes === m && <Check aria-hidden className="size-4" />}
                  {m === null ? '指定なし' : `${m}分以内`}
                </button>
              ))}
            </div>
          </fieldset>

          <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border bg-card px-4 py-2">
            <input
              type="checkbox"
              checked={filter.excludeNg}
              onChange={(e) => setFilter({ ...filter, excludeNg: e.target.checked })}
              className="size-6 shrink-0 accent-primary"
            />
            <span>食べられないもの（アレルギー・苦手）を含むレシピを除く</span>
          </label>
        </div>

        <div className="grid grid-cols-2 gap-2 border-t pt-3">
          <Button
            variant="outline"
            onClick={() => setFilter({ ...emptyFilter, favorite: filter.favorite })}
          >
            すべて外す
          </Button>
          <Button onClick={() => onOpenChange(false)}>{resultCount}件を見る</Button>
        </div>
      </SheetContent>
    </Sheet>
  )
}
