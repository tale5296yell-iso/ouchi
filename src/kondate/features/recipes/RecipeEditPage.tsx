import { ArrowLeft, Check, Plus, TriangleAlert, X } from 'lucide-react'
import { useId, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'

import {
  type AisleId,
  ApiError,
  type Ingredient,
  MAX_SERVINGS,
  type Recipe,
  type RecipeWithNg,
  useHousehold,
  useRecipes,
  useSaveRecipe,
  useUpdateRecipe,
} from '@/kondate/api'
import { AllergenBadges } from '@/kondate/components/AllergenBadge'
import { AppHeader } from '@/kondate/components/AppHeader'
import { EmptyState } from '@/kondate/components/EmptyState'
import { QueryBoundary } from '@/kondate/components/QueryBoundary'
import { Button } from '@/kondate/components/ui/button'
import { Input } from '@/kondate/components/ui/input'
import { Skeleton } from '@/kondate/components/ui/skeleton'
import { toast } from '@/kondate/components/ui/sonner'
import { Textarea } from '@/kondate/components/ui/textarea'
import { aisleFor, ingredientAisle, recipeSections } from '@/kondate/lib/aisles'
import { findNgMatches, hasAllergy } from '@/kondate/lib/allergen'
import { familyServings, parseServingsInput } from '@/kondate/lib/servings'
import { cn } from '@/kondate/lib/utils'
import { RecipeAisleSelect } from './RecipeAisleSelect'
import { ratingLabels } from './RecipeMeta'
import { ServingsField } from './ServingsField'
import { recipeEmojis, TagPicker } from './TagPicker'

/*
 * レシピの編集。料理名・絵文字・時間・評価・タグ・材料・作り方・取り分けメモを直して「保存」。
 * 見本のレシピも直せる。材料を変えると、食べられないものの警告もその場で変わる。
 * 保存するまでは何も変わらない（「やめる」で詳細に戻る）。
 */
/** 新しいレシピの空の形（/recipes/new。旧 kondate-ui は取り込みからだけ登録した。取り込みは K-4） */
const blankRecipe: RecipeWithNg = {
  id: '',
  name: '',
  emoji: '🍳',
  minutes: 20,
  servings: null,
  tags: [],
  rating: null,
  ingredients: [],
  steps: [],
  kidsNote: null,
  imported: false,
  ngMatches: [],
}

export function RecipeNewPage() {
  return <EditForm recipe={blankRecipe} />
}

export function RecipeEditPage() {
  const { id } = useParams()
  const recipes = useRecipes()
  return (
    <QueryBoundary
      query={recipes}
      loading={
        <div className="flex flex-col gap-3 pt-4">
          <Skeleton className="h-10 w-2/3" />
          <Skeleton className="h-64" />
        </div>
      }
    >
      {(data) => {
        const recipe = data.find((r) => r.id === id)
        if (!recipe) {
          return (
            <>
              <AppHeader title="レシピを編集" />
              <EmptyState
                emoji="📖"
                title="レシピが見つかりません"
                description="削除されたか、アドレスが違うかもしれません。"
                action={
                  <Button asChild variant="outline">
                    <Link to="/recipes">レシピ一覧へ</Link>
                  </Button>
                }
              />
            </>
          )
        }
        return <EditForm key={recipe.id} recipe={recipe} />
      }}
    </QueryBoundary>
  )
}

type Row = {
  key: string
  name: string
  quantity: string
  unit: string
  original?: Ingredient
  selected?: AisleId
}

let rowSeq = 0
const toRow = (original?: Ingredient): Row => ({
  key: `row-${rowSeq++}`,
  name: original?.name ?? '',
  quantity: original?.quantity?.toString() ?? '',
  unit: original?.unit ?? '',
  original,
})

// 手で選び直したらその指定を優先。入力中は材料名が変わるたびに推測する。
function rowAisle({ selected, original, name }: Row): AisleId {
  if (selected) return selected
  if (original && original.name.trim() === name.trim()) return ingredientAisle(original)
  return aisleFor(name.trim())
}

function toIngredient(row: Row): Ingredient {
  const { original, quantity, unit } = row
  const name = row.name.trim()
  const aisle = rowAisle(row)
  // 数量だけを直したとき、旧端末で「魚」が「肉」などに変わらないようにする。
  const sections =
    original && original.name.trim() === name && ingredientAisle(original) === aisle
      ? { section: original.section, aisle }
      : recipeSections(name, aisle)
  return {
    name,
    quantity: quantity.trim() === '' ? null : Number(quantity),
    unit: unit.trim(),
    ...sections,
  }
}

const ratings: Array<[Recipe['rating'], string]> = [
  ['good', ratingLabels.good],
  ['ok', ratingLabels.ok],
  ['bad', ratingLabels.bad],
  [null, 'まだ'],
]

function EditForm({ recipe }: { recipe: RecipeWithNg }) {
  const household = useHousehold()
  const isNew = recipe.id === ''
  const update = useUpdateRecipe()
  const create = useSaveRecipe()
  const pending = update.isPending || create.isPending
  const navigate = useNavigate()
  const back = isNew ? '/recipes' : `/recipes/${recipe.id}`
  const [name, setName] = useState(recipe.name)
  const [emoji, setEmoji] = useState(recipe.emoji)
  const [minutes, setMinutes] = useState(String(recipe.minutes))
  // 未登録（2026-12-04 より前のレシピ）は空から。入れないと保存できない
  const [servings, setServings] = useState(recipe.servings == null ? '' : String(recipe.servings))
  const [rating, setRating] = useState<Recipe['rating']>(recipe.rating)
  const [tags, setTags] = useState<string[]>(recipe.tags)
  // 再取得で props が変わっても、編集中の行と同じ時点の材料を照合する。
  const [baseIngredients] = useState(recipe.ingredients)
  const [rows, setRows] = useState<Row[]>(() => (isNew ? [toRow()] : recipe.ingredients.map(toRow)))
  const [steps, setSteps] = useState((recipe.steps ?? []).join('\n'))
  const [kidsNote, setKidsNote] = useState(recipe.kidsNote ?? '')
  const ids = { name: useId(), minutes: useId(), steps: useId(), kids: useId() }

  const ingredients = rows.filter((r) => r.name.trim()).map(toIngredient)
  const ngMatches = findNgMatches(ingredients, household.data?.ngFoods ?? [])
  const minutesNum = Number(minutes)
  const servingsNum = parseServingsInput(servings)
  const problem = !name.trim()
    ? '料理名を入れてください'
    : !Number.isInteger(minutesNum) || minutesNum < 1 || minutesNum > 300
      ? '調理時間は1〜300分の数で入れてください'
      : servingsNum === null
        ? `何人前かを1〜${MAX_SERVINGS}の数で入れてください`
        : ingredients.length === 0
          ? '材料を1つ以上入れてください'
          : ingredients.some((i) => i.quantity !== null && !(i.quantity > 0))
            ? '材料の数量は0より大きい数で入れてください（なければ空のまま）'
            : null

  const setRow = (key: string, patch: Partial<Row>) =>
    setRows((list) => list.map((r) => (r.key === key ? { ...r, ...patch } : r)))

  async function onSave() {
    if (problem || servingsNum === null) return
    try {
      const input = {
        name: name.trim(),
        emoji,
        minutes: minutesNum,
        servings: servingsNum,
        tags,
        rating,
        ingredients,
        steps: steps
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        kidsNote: kidsNote.trim() || null,
        imported: recipe.imported ?? false,
      }
      const saved = isNew
        ? await create.mutateAsync(input)
        : await update.mutateAsync({ id: recipe.id, recipe: input, baseIngredients })
      navigate(`/recipes/${saved.id}`)
      toast(`「${saved.name}」を保存しました`)
    } catch (error) {
      toast(
        error instanceof ApiError ? error.message : '保存できませんでした。もう一度お試しください',
      )
    }
  }

  return (
    <>
      <AppHeader
        title={isNew ? 'レシピを登録' : 'レシピを編集'}
        subtitle={isNew ? undefined : recipe.name}
      />
      <Button asChild variant="ghost" className="-ml-2 mb-2">
        <Link to={back}>
          <ArrowLeft aria-hidden />
          {isNew ? '登録をやめる' : '編集をやめる'}
        </Link>
      </Button>

      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-1">
          <label htmlFor={ids.name} className="font-bold">
            料理名
          </label>
          <Input
            id={ids.name}
            value={name}
            maxLength={40}
            aria-invalid={name.trim().length === 0}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        <fieldset>
          <legend className="mb-1 font-bold">絵文字</legend>
          <div className="flex flex-wrap gap-1">
            {[...new Set([recipe.emoji, ...recipeEmojis])].map((e) => (
              <button
                key={e}
                type="button"
                aria-pressed={emoji === e}
                aria-label={`絵文字 ${e}`}
                onClick={() => setEmoji(e)}
                className={cn(
                  'flex size-12 items-center justify-center rounded-md border text-2xl outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                  emoji === e ? 'border-primary bg-accent' : 'border-input bg-card',
                )}
              >
                {e}
              </button>
            ))}
          </div>
        </fieldset>

        <div className="flex flex-wrap items-start gap-6">
          <div className="flex flex-col gap-1">
            <label htmlFor={ids.minutes} className="font-bold">
              調理時間（分）
            </label>
            <Input
              id={ids.minutes}
              type="number"
              inputMode="numeric"
              min={1}
              max={300}
              value={minutes}
              onChange={(e) => setMinutes(e.target.value)}
              className="w-28"
            />
          </div>
          <ServingsField
            value={servings}
            onChange={setServings}
            start={familyServings({ length: household.data?.memberCount ?? 1 })}
            hint={
              recipe.servings == null && (
                <p className="text-muted-foreground">
                  まだ入れていません。材料が何人分の量かを入れてください。
                </p>
              )
            }
          />
          <fieldset>
            <legend className="mb-1 font-bold">評価</legend>
            <div className="flex flex-wrap gap-2">
              {ratings.map(([value, label]) => (
                <button
                  key={label}
                  type="button"
                  aria-pressed={rating === value}
                  onClick={() => setRating(value)}
                  className={cn(
                    'flex min-h-12 items-center gap-1 rounded-full border px-4 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                    rating === value
                      ? 'border-primary bg-accent font-bold'
                      : 'border-input bg-card',
                  )}
                >
                  {rating === value && <Check aria-hidden className="size-4" />}
                  {label}
                </button>
              ))}
            </div>
          </fieldset>
        </div>

        <TagPicker value={tags} onChange={setTags} />

        <section aria-labelledby="edit-ingredients" className="flex flex-col gap-3">
          <h2 id="edit-ingredients" className="text-lg font-bold">
            材料
          </h2>
          {hasAllergy(ngMatches) && (
            <p
              role="alert"
              className="flex items-start gap-2 rounded-md border-2 border-destructive bg-destructive-soft p-3 font-bold text-destructive"
            >
              <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0" />
              家族のアレルギーの食材を含みます。献立に入れるときは確認があります。
            </p>
          )}
          <AllergenBadges matches={ngMatches} />
          <ul className="flex flex-col gap-3">
            {rows.map((row, i) => (
              <li key={row.key}>
                <IngredientRow
                  index={i}
                  row={row}
                  onChange={(patch) => setRow(row.key, patch)}
                  onRemove={() => setRows((list) => list.filter((r) => r.key !== row.key))}
                />
              </li>
            ))}
          </ul>
          <Button
            variant="outline"
            className="self-start"
            onClick={() => setRows((list) => [...list, toRow()])}
          >
            <Plus aria-hidden />
            材料を追加
          </Button>
        </section>

        <div className="flex flex-col gap-1">
          <label htmlFor={ids.steps} className="text-lg font-bold">
            作り方
          </label>
          <p className="text-sm text-muted-foreground">1行に1つの手順を書きます。</p>
          <Textarea
            id={ids.steps}
            value={steps}
            onChange={(e) => setSteps(e.target.value)}
            className="min-h-40"
            placeholder={'例:\n玉ねぎを薄切りにする\n肉を焼く'}
          />
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor={ids.kids} className="text-lg font-bold">
            取り分けメモ（任意）
          </label>
          <Textarea
            id={ids.kids}
            value={kidsNote}
            maxLength={300}
            onChange={(e) => setKidsNote(e.target.value)}
            placeholder="例: 子どもの分は、辛味を入れる前に取り分ける"
          />
        </div>
      </div>

      <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] -mx-4 mt-4 flex flex-col gap-2 border-t bg-background/95 px-4 py-3 backdrop-blur lg:bottom-0">
        {problem && (
          <p role="alert" className="font-bold text-destructive">
            {problem}
          </p>
        )}
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => navigate(back)}>
            やめる
          </Button>
          <Button
            className="flex-1"
            disabled={problem !== null || pending}
            onClick={() => void onSave()}
          >
            <Check aria-hidden />
            保存
          </Button>
        </div>
      </div>
    </>
  )
}

function IngredientRow({
  index,
  row,
  onChange,
  onRemove,
}: {
  index: number
  row: Row
  onChange: (patch: Partial<Row>) => void
  onRemove: () => void
}) {
  const ids = { name: useId(), qty: useId(), unit: useId() }
  const label = row.name.trim() || `${index + 1}つ目の材料`
  return (
    <div className="flex flex-col gap-2 rounded-lg border bg-card p-3">
      <div className="flex items-end gap-2">
        <div className="flex flex-1 flex-col gap-1">
          <label htmlFor={ids.name} className="text-sm font-bold">
            {index + 1}つ目の材料
          </label>
          <Input
            id={ids.name}
            value={row.name}
            maxLength={40}
            placeholder="例: 玉ねぎ"
            onChange={(e) => onChange({ name: e.target.value })}
          />
        </div>
        <Button variant="ghost" size="icon" aria-label={`${label}を削除`} onClick={onRemove}>
          <X />
        </Button>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2 sm:grid-cols-[6rem_6rem_minmax(0,1fr)]">
        <div className="flex flex-col gap-1">
          <label htmlFor={ids.qty} className="text-sm">
            数量
          </label>
          <Input
            id={ids.qty}
            value={row.quantity}
            inputMode="decimal"
            placeholder="例: 2"
            onChange={(e) => onChange({ quantity: e.target.value })}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={ids.unit} className="text-sm">
            単位
          </label>
          <Input
            id={ids.unit}
            value={row.unit}
            maxLength={10}
            placeholder="例: 個"
            onChange={(e) => onChange({ unit: e.target.value })}
          />
        </div>
        <div className="col-span-2 min-w-0 sm:col-span-1">
          <RecipeAisleSelect
            value={rowAisle(row)}
            onChange={(selected) => onChange({ selected })}
          />
        </div>
      </div>
    </div>
  )
}
