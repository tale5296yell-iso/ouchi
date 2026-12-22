import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  CircleAlert,
  ClipboardPaste,
  ImagePlus,
  ScanText,
  TriangleAlert,
  X,
} from 'lucide-react'
import { useId, useState } from 'react'
import { Link, useNavigate } from 'react-router'

import {
  MAX_RECIPE_IMAGES,
  MAX_SERVINGS,
  type NewRecipe,
  type RecipeImage,
  type RecipeImportPreview,
  useHousehold,
  useParseRecipe,
  useParseRecipeImage,
  useSaveRecipe,
} from '@/kondate/api'
import { AllergenBadges } from '@/kondate/components/AllergenBadge'
import { AppHeader } from '@/kondate/components/AppHeader'
import { Button } from '@/kondate/components/ui/button'
import { Input } from '@/kondate/components/ui/input'
import { Skeleton } from '@/kondate/components/ui/skeleton'
import { toast } from '@/kondate/components/ui/sonner'
import { Textarea } from '@/kondate/components/ui/textarea'
import { formatQuantity } from '@/kondate/features/shopping/ShoppingRow'
import { ingredientAisle, recipeSections } from '@/kondate/lib/aisles'
import { hasAllergy } from '@/kondate/lib/allergen'
import { newId } from '@/kondate/lib/id'
import { prepareRecipeImage } from '@/kondate/lib/image'
import { sampleRecipeText } from '@/kondate/lib/recipeText'
import { familyServings, parseServingsInput } from '@/kondate/lib/servings'
import { cn } from '@/kondate/lib/utils'
import { RecipeAisleSelect } from './RecipeAisleSelect'
import { ServingsField } from './ServingsField'
import { recipeEmojis as emojis, TagPicker } from './TagPicker'

/*
 * レシピ取り込み。文字を貼り付ける／写真から読み取る → 読み取り中 → 確認（この内容で登録しますか？）→ 保存。
 * 読み取っただけでは保存しない。確認画面で人が確かめて「この内容で登録する」を押したときだけ保存する（デザイン原則4）。
 * 確認画面では、材料名をそろえた箇所を「元の表記 → そろえた名前」のチップで見せ、タグを選べる。
 * 文字は AI（キーがなければアプリ内の簡易な読み取り）、写真は AI で読み取る。
 */

type Method = 'text' | 'photo'
type Photo = { id: string; image: RecipeImage; url: string }

export function RecipeImportPage() {
  const [method, setMethod] = useState<Method>('text')
  const [text, setText] = useState('')
  const [photos, setPhotos] = useState<Photo[]>([])
  const parseText = useParseRecipe()
  const parseImage = useParseRecipeImage()
  const parse = method === 'text' ? parseText : parseImage
  const textId = useId()
  const hintId = useId()

  const backToInput = () => {
    parseText.reset()
    parseImage.reset()
  }

  return (
    <>
      <AppHeader title="レシピを取り込む" />
      <Button asChild variant="ghost" className="-ml-2 mb-2">
        <Link to="/recipes">
          <ArrowLeft aria-hidden />
          レシピ一覧へ
        </Link>
      </Button>

      {parse.isIdle && (
        <fieldset className="mb-4 grid grid-cols-2 gap-2">
          <legend className="mb-2 font-bold">取り込み方</legend>
          {(
            [
              ['text', '文字を貼り付ける', ClipboardPaste],
              ['photo', '写真から読み取る', Camera],
            ] as const
          ).map(([value, label, Icon]) => (
            <button
              key={value}
              type="button"
              aria-pressed={method === value}
              onClick={() => setMethod(value)}
              className={cn(
                'flex min-h-12 items-center justify-center gap-2 rounded-md border px-3 py-2 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                method === value ? 'border-primary bg-accent font-bold' : 'border-input bg-card',
              )}
            >
              {method === value ? (
                <Check aria-hidden className="size-4" />
              ) : (
                <Icon aria-hidden className="size-4" />
              )}
              {label}
            </button>
          ))}
        </fieldset>
      )}

      {parse.isIdle && method === 'photo' && (
        <PhotoInput
          photos={photos}
          onPhotos={setPhotos}
          onSubmit={() => photos.length > 0 && parseImage.mutate(photos.map((p) => p.image))}
        />
      )}

      {parse.isIdle && method === 'text' && (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            parseText.mutate(text)
          }}
        >
          <label htmlFor={textId} className="font-bold">
            レシピの文字
          </label>
          <p id={hintId} className="text-muted-foreground">
            料理サイトやメモのレシピをコピーして貼り付けます。「材料」「作り方」の見出しがあると読み取りやすくなります。
          </p>
          <Textarea
            id={textId}
            aria-describedby={hintId}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={'例:\n肉じゃが\n材料\nじゃがいも 3個\n…'}
            className="min-h-64"
          />
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => setText(sampleRecipeText)}>
              <ClipboardPaste aria-hidden />
              見本を貼る
            </Button>
            <Button type="submit" className="flex-1" disabled={!text.trim()}>
              <ScanText aria-hidden />
              読み取る
            </Button>
          </div>
        </form>
      )}

      {parse.isPending && (
        <div aria-busy="true" className="flex flex-col gap-3">
          <p role="status" className="flex items-center gap-2 font-bold">
            <ScanText aria-hidden className="size-5 text-primary motion-safe:animate-pulse" />
            読み取っています…
          </p>
          <Skeleton className="h-12" />
          <Skeleton className="h-48" />
          <Skeleton className="h-32" />
        </div>
      )}

      {parse.isError && (
        <div role="alert" className="flex flex-col items-start gap-3 rounded-lg border bg-card p-5">
          <p className="font-heading text-lg font-bold">読み取れませんでした</p>
          <p className="text-muted-foreground">{parse.error.message}</p>
          <Button variant="outline" onClick={backToInput}>
            <ArrowLeft aria-hidden />
            {method === 'text' ? '貼り付けに戻る' : '写真を選び直す'}
          </Button>
        </div>
      )}

      {parse.isSuccess && (
        <Preview
          preview={parse.data}
          photos={method === 'photo' ? photos : []}
          onBack={backToInput}
        />
      )}
    </>
  )
}

/**
 * 写真を選ぶ（スマホではカメラで撮るか、アルバムから選べる）。
 * 1枚に収まらないレシピ（材料と作り方が別の画面の写しなど）は、5枚まで足して1つのレシピとして読み取る。
 */
function PhotoInput({
  photos,
  onPhotos,
  onSubmit,
}: {
  photos: Photo[]
  onPhotos: (p: Photo[]) => void
  onSubmit: () => void
}) {
  const inputId = useId()
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const room = MAX_RECIPE_IMAGES - photos.length

  async function onFiles(list: FileList | null) {
    const files = Array.from(list ?? [])
    if (files.length === 0) return
    setError(null)
    setLoading(true)
    const added: Photo[] = []
    let failed = 0
    for (const file of files.slice(0, room)) {
      try {
        added.push({ id: newId('p'), ...(await prepareRecipeImage(file)) })
      } catch {
        failed++
      }
    }
    onPhotos([...photos, ...added])
    if (failed > 0) {
      setError(`読み込めない写真が${failed}枚ありました。別の写真を選んでください`)
    } else if (files.length > room) {
      setError(`写真は${MAX_RECIPE_IMAGES}枚までです。最初の${room}枚を使います`)
    }
    setLoading(false)
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-muted-foreground">
        料理本・レシピのカード・手書きのメモ・画面の写しなどの写真から、AI
        が料理名・材料・作り方を読み取ります。1枚に収まらないときは、{MAX_RECIPE_IMAGES}
        枚まで足せます（1つのレシピとしてまとめて読みます）。読み取った内容は、登録の前に必ず確認できます。
      </p>

      {photos.length > 0 && (
        <ol aria-label="選んだ写真" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {photos.map((p, i) => (
            <li key={p.id} className="relative overflow-hidden rounded-lg border bg-card">
              <img
                src={p.url}
                alt={`選んだレシピの写真（${i + 1}枚目）`}
                className="h-40 w-full object-contain"
              />
              <span className="absolute top-1 left-1 rounded-full bg-card/90 px-2 py-0.5 text-sm font-bold tabular-nums">
                {i + 1}枚目
              </span>
              <Button
                variant="outline"
                size="icon"
                aria-label={`${i + 1}枚目の写真を外す`}
                className="absolute top-1 right-1 bg-card/90"
                onClick={() => onPhotos(photos.filter((x) => x.id !== p.id))}
              >
                <X aria-hidden />
              </Button>
            </li>
          ))}
        </ol>
      )}

      {room > 0 && (
        <label
          htmlFor={inputId}
          className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-md border border-input bg-card px-4 py-2 font-bold focus-within:ring-[3px] focus-within:ring-ring/50"
        >
          <ImagePlus aria-hidden className="size-5" />
          {photos.length === 0 ? '写真を撮る・選ぶ' : '写真を足す（続きのページなど）'}
          <input
            id={inputId}
            type="file"
            accept="image/*"
            multiple
            className="sr-only"
            onChange={(e) => {
              void onFiles(e.target.files)
              // 同じ写真をもう一度選べるようにする
              e.target.value = ''
            }}
          />
        </label>
      )}
      {loading && (
        <p role="status" className="text-muted-foreground">
          写真を準備しています…
        </p>
      )}
      {error && (
        <p role="alert" className="font-bold text-destructive">
          {error}
        </p>
      )}
      <p className="text-sm text-muted-foreground">
        AI の料金が1回あたり数円〜十数円かかります（写真の枚数が多いほど少し増えます。設定の「AI
        の使用額」で確かめられます）。
      </p>
      <Button disabled={photos.length === 0 || loading} onClick={onSubmit}>
        <ScanText aria-hidden />
        {photos.length <= 1 ? 'この写真を読み取る' : `${photos.length}枚の写真を読み取る`}
      </Button>
    </div>
  )
}

function Preview({
  preview,
  photos,
  onBack,
}: {
  preview: RecipeImportPreview
  photos: Photo[]
  onBack: () => void
}) {
  // 同じ材料が複数行に分かれる場合も、選んだ売り場はその行だけに適用する。
  const [rows, setRows] = useState(() =>
    preview.ingredients.map((ing) => ({ key: newId(), ing, aisle: ingredientAisle(ing) })),
  )
  const [name, setName] = useState(preview.name)
  const [emoji, setEmoji] = useState(emojis[0])
  const [minutes, setMinutes] = useState(preview.minutes?.toString() ?? '')
  const [tags, setTags] = useState<string[]>(preview.tags ?? [])
  // 読み取れなかったときは空のまま（黙って適当な数で埋めない。入れないと登録できない）
  const [servings, setServings] = useState(preview.servings?.toString() ?? '')
  const household = useHousehold()
  const save = useSaveRecipe()
  const navigate = useNavigate()
  const nameId = useId()
  const minutesId = useId()
  const ngByName = new Map(preview.ngMatches.map((m) => [m.ingredientName, m]))
  const normalized = preview.ingredients.filter((i) => i.raw !== i.name).length

  const servingsNum = parseServingsInput(servings)
  const problem = !name.trim()
    ? '料理名を入れてください'
    : servingsNum === null
      ? `何人前かを1〜${MAX_SERVINGS}の数で入れてください`
      : null

  async function onSave() {
    if (problem || servingsNum === null) return
    try {
      const recipe: NewRecipe = {
        name: name.trim(),
        emoji,
        minutes: Number(minutes) || 30,
        servings: servingsNum,
        tags,
        rating: null,
        ingredients: rows.map(({ ing: { raw: _raw, ...i }, aisle }) => ({
          ...i,
          ...(aisle === ingredientAisle(i) ? { aisle } : recipeSections(i.name, aisle)),
        })),
        steps: preview.steps,
        kidsNote: null,
        imported: true,
      }
      const saved = await save.mutateAsync(recipe)
      navigate(`/recipes/${saved.id}`)
      toast(`「${saved.name}」を保存しました`)
    } catch {
      toast('保存できませんでした。もう一度お試しください')
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <h2 className="text-xl font-bold">この内容で登録しますか？</h2>
      <p className="rounded-md bg-muted p-3">
        読み取った内容を確かめて、違うところは直してください。まだ登録されていません。材料{' '}
        {preview.ingredients.length}件
        {normalized > 0 && `（うち${normalized}件は表記をそろえました）`}、作り方{' '}
        {preview.steps.length}手順。
      </p>
      {photos.length > 0 && (
        <div className={cn('grid gap-2', photos.length > 1 && 'grid-cols-2 sm:grid-cols-3')}>
          {photos.map((photo, i) => (
            <img
              key={photo.id}
              src={photo.url}
              alt={`読み取ったレシピの写真（${i + 1}枚目）`}
              className="max-h-56 w-full rounded-lg border object-contain"
            />
          ))}
        </div>
      )}

      {hasAllergy(preview.ngMatches) && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-md border-2 border-destructive bg-destructive-soft p-3 font-bold text-destructive"
        >
          <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0" />
          家族のアレルギーの食材を含みます。保存はできますが、献立に入れるときは確認があります。
        </p>
      )}
      <AllergenBadges matches={preview.ngMatches} />

      <div className="flex flex-col gap-1">
        <label htmlFor={nameId} className="font-bold">
          料理名
        </label>
        <Input
          id={nameId}
          value={name}
          maxLength={40}
          aria-invalid={name.trim().length === 0}
          onChange={(e) => setName(e.target.value)}
        />
      </div>

      <div className="flex flex-wrap gap-5">
        <fieldset>
          <legend className="mb-1 font-bold">絵文字</legend>
          <div className="flex flex-wrap gap-1">
            {emojis.map((e) => (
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
        <div className="flex flex-col gap-1">
          <label htmlFor={minutesId} className="font-bold">
            調理時間（分）
          </label>
          <Input
            id={minutesId}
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
          start={familyServings(household.data?.members ?? [])}
          hint={
            preview.servings === null ? (
              <p className="text-muted-foreground">
                レシピに書いていなかったので、材料が何人分の量かを入れてください。
              </p>
            ) : (
              preview.servingsEstimated && (
                <p className="flex items-start gap-1 font-bold text-caution-foreground">
                  <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
                  レシピに書いていなかったので、AI が材料の量から推し量りました。確かめてください。
                </p>
              )
            )
          }
        />
      </div>

      <TagPicker value={tags} onChange={setTags} />

      <section aria-labelledby="import-ingredients" className="flex flex-col gap-2">
        <h2 id="import-ingredients" className="text-lg font-bold">
          材料
        </h2>
        <ul className="flex flex-col divide-y rounded-lg border bg-card">
          {rows.map(({ key, ing, aisle }) => {
            const ng = ngByName.get(ing.name)
            const qty = formatQuantity(ing)
            return (
              <li
                key={key}
                className={cn(
                  'flex flex-col gap-1 px-4 py-3',
                  ng?.severity === 'allergy' && 'bg-destructive-soft',
                  ng?.severity === 'dislike' && 'bg-caution',
                )}
              >
                <div className="flex items-center gap-3">
                  <span className="min-w-0 flex-1 font-bold">
                    {ing.name}
                    {ng && (
                      <span
                        className={cn(
                          'ml-2 inline-flex items-center gap-1 text-sm',
                          ng.severity === 'allergy'
                            ? 'text-destructive'
                            : 'text-caution-foreground',
                        )}
                      >
                        {ng.severity === 'allergy' && (
                          <TriangleAlert aria-hidden className="size-4" />
                        )}
                        {ng.severity === 'allergy' ? 'アレルギー' : '苦手'}
                      </span>
                    )}
                  </span>
                  {qty && <span className="tabular-nums text-muted-foreground">{qty}</span>}
                </div>
                {ing.raw !== ing.name && (
                  <span className="inline-flex items-center gap-1 self-start rounded-full border border-input bg-card px-2.5 py-0.5 text-sm">
                    <span className="sr-only">表記をそろえました: </span>
                    {ing.raw}
                    <ArrowRight aria-hidden className="size-3.5" />
                    <span className="sr-only">から</span>
                    {ing.name}
                  </span>
                )}
                <RecipeAisleSelect
                  ingredient={ing.name}
                  value={aisle}
                  onChange={(value) =>
                    setRows((list) =>
                      list.map((row) => (row.key === key ? { ...row, aisle: value } : row)),
                    )
                  }
                />
              </li>
            )
          })}
        </ul>
      </section>

      {preview.steps.length > 0 && (
        <section aria-labelledby="import-steps" className="flex flex-col gap-2">
          <h2 id="import-steps" className="text-lg font-bold">
            作り方
          </h2>
          <ol className="flex list-decimal flex-col gap-2 rounded-lg border bg-card py-3 pr-4 pl-9">
            {preview.steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        </section>
      )}

      <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] -mx-4 flex flex-col gap-2 border-t bg-background/95 px-4 py-3 backdrop-blur lg:bottom-0">
        {problem && (
          <p role="alert" className="font-bold text-destructive">
            {problem}
          </p>
        )}
        <div className="@container flex gap-2">
          <Button className="@max-[19rem]:px-2" variant="outline" onClick={onBack}>
            <ArrowLeft aria-hidden />
            戻る
          </Button>
          <Button
            className="flex-1 @max-[19rem]:px-2"
            aria-label="この内容で登録する"
            disabled={problem !== null || save.isPending}
            onClick={() => void onSave()}
          >
            <Check aria-hidden />
            <span>
              <span className="@max-[17rem]:sr-only">この内容で</span>登録する
            </span>
          </Button>
        </div>
      </div>
    </div>
  )
}
