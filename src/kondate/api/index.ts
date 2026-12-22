import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { withFavorite } from '@/kondate/lib/recipeTags'
import { wipeKondateDevice } from '@/kondate/scope'
import { ApiError } from './client'
import type {
  AiUsage,
  Budget,
  ChatReply,
  ChatRequest,
  HomeData,
  Ingredient,
  MealChange,
  Member,
  NgFood,
  RecipeImage,
  RecipeImportPreview,
  RecipeInput,
  RecipeWithNg,
  WeekPlan,
} from './schema'

/*
 * こんだての画面から使う API（/api/kondate/*）。ログインはおうちの Cookie。
 * 旧 kondate-ui の mock のアダプタは持ち込まない（公開の版は本物の API だけ。4.12）。
 * K-1 はレシピと、その表示に要る設定（NG 食材と人数）だけ。
 */

const TIMEOUT_MS = 15_000
/** AI に写真を読ませる・相談するときは時間がかかる */
const AI_TIMEOUT_MS = 90_000

type ErrorBody = { error?: { code?: string; message?: string } }

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  timeoutMs = TIMEOUT_MS,
): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api/kondate${path}`, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch {
    throw new ApiError(
      'サーバーに接続できませんでした。電波のある所でもう一度お試しください',
      'network',
    )
  }
  if (res.ok) return (await res.json()) as T
  const err = ((await res.json().catch(() => null)) as ErrorBody | null)?.error
  if (res.status === 401 || err?.code === 'no_family') {
    // ログインが切れた・家族から外れた：こんだての端末の控えを消す（4.8）
    void wipeKondateDevice()
    throw new ApiError(err?.message ?? 'ログインしてください', 'unauthorized')
  }
  if (err?.code === 'kondate_closed') throw new ApiError(err.message ?? '', 'closed')
  throw new ApiError(err?.message ?? 'サーバーでエラーが起きました', 'server')
}

/** 画面の外（AI に頼むの会話など）から呼ぶ API */
export const api = {
  getWeekPlan: (weekStart: string) =>
    request<WeekPlan>('GET', `/weeks/${encodeURIComponent(weekStart)}`),
  sendChat: (req: ChatRequest) => request<ChatReply>('POST', '/chat', req, AI_TIMEOUT_MS),
}

export type KondateStatus = { enabled: boolean; ngConfirmed: boolean }
export type KondateHousehold = {
  /** 家族（おうちの members。こんだてで変えられるのは子どもの年齢だけ） */
  members: Member[]
  ngFoods: NgFood[]
  noNgFoodsConfirmed: boolean
  budget: Budget
  onboarded: boolean
  /** 設定・NG・材料の版。保存のときに送り、ほかの端末で変わっていたら 409 */
  version: number
  memberCount: number
}

export type HouseholdSave = {
  version: number
  budget: Budget
  noNgFoodsConfirmed: boolean
  ngFoods: NgFood[]
  ages: Record<string, number | null>
  onboard?: boolean
}

export const queryKeys = {
  status: ['kondate', 'status'] as const,
  household: ['kondate', 'household'] as const,
  recipes: ['kondate', 'recipes'] as const,
  home: (date: string) => ['kondate', 'home', date] as const,
  week: (weekStart: string) => ['kondate', 'week', weekStart] as const,
}

export function useHome(date: string) {
  return useQuery({
    queryKey: queryKeys.home(date),
    queryFn: () => request<HomeData>('GET', `/home?date=${encodeURIComponent(date)}`),
  })
}

export function useWeekPlan(weekStart: string) {
  return useQuery({
    queryKey: queryKeys.week(weekStart),
    queryFn: () => request<WeekPlan>('GET', `/weeks/${encodeURIComponent(weekStart)}`),
  })
}

/** 献立の変更。成功すると取り消し用の previous を返す。断られたら ApiError の文を出す */
export function useApplyMealChanges() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (changes: MealChange[]) =>
      request<{ previous: MealChange[] }>('POST', '/meal-changes', { changes }),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['kondate', 'week'] })
      qc.invalidateQueries({ queryKey: ['kondate', 'home'] })
      // 献立に入った回数（よく作る順）が変わる
      qc.invalidateQueries({ queryKey: queryKeys.recipes })
    },
  })
}

export function useKondateStatus() {
  return useQuery({
    queryKey: queryKeys.status,
    queryFn: () => request<KondateStatus>('GET', '/status'),
  })
}

export function useHousehold() {
  return useQuery({
    queryKey: queryKeys.household,
    queryFn: () => request<KondateHousehold>('GET', '/household'),
  })
}

export function useSaveHousehold() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: HouseholdSave) => request<KondateHousehold>('PUT', '/household', body),
    onSuccess: (saved) => {
      qc.setQueryData(queryKeys.household, saved)
      // NG が変わると、レシピ・献立・ホームの警告も変わる
      qc.invalidateQueries({ queryKey: ['kondate'] })
    },
  })
}

export function useAiUsage() {
  return useQuery({
    queryKey: ['kondate', 'ai-usage'],
    queryFn: () => request<AiUsage>('GET', '/ai/usage'),
  })
}

export function useRecipes() {
  return useQuery({
    queryKey: queryKeys.recipes,
    queryFn: () => request<RecipeWithNg[]>('GET', '/recipes'),
  })
}

export function useParseRecipe() {
  return useMutation({
    mutationFn: (text: string) =>
      request<RecipeImportPreview>('POST', '/recipes/parse', { text }, AI_TIMEOUT_MS),
  })
}

export function useParseRecipeImage() {
  return useMutation({
    mutationFn: (images: RecipeImage[]) =>
      request<RecipeImportPreview>('POST', '/recipes/parse-image', { images }, AI_TIMEOUT_MS),
  })
}

export function useSaveRecipe() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (recipe: RecipeInput) => request<RecipeWithNg>('POST', '/recipes', recipe),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.recipes }),
  })
}

export function useUpdateRecipe() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: { id: string; recipe: RecipeInput; baseIngredients: Ingredient[] }) =>
      request<RecipeWithNg>('PUT', `/recipes/${encodeURIComponent(v.id)}`, {
        ...v.recipe,
        baseIngredients: v.baseIngredients,
      }),
    onError: () => qc.invalidateQueries({ queryKey: queryKeys.recipes }),
    // 料理名や材料が変わると、献立の表示・NG の警告も変わる
    onSuccess: () => qc.invalidateQueries({ queryKey: ['kondate'] }),
  })
}

export function useDeleteRecipe() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) =>
      request<{ ok: true }>('DELETE', `/recipes/${encodeURIComponent(id)}`),
    // 献立に入っていた分はメモに変わる
    onSuccess: () => qc.invalidateQueries({ queryKey: ['kondate'] }),
  })
}

/** お気に入りを付ける・外す（家族で共有。押した瞬間に画面へ反映し、失敗したら戻す） */
export function useToggleFavorite() {
  const qc = useQueryClient()
  const key = queryKeys.recipes
  return useMutation({
    mutationFn: ({ recipe, on }: { recipe: RecipeWithNg; on: boolean }) => {
      // タグだけを変える専用の API（レシピ本体を送らず、他の人の編集を巻き戻さない）
      return request<RecipeWithNg>('PATCH', `/recipes/${encodeURIComponent(recipe.id)}/favorite`, {
        on,
      })
    },
    onMutate: async ({ recipe, on }) => {
      await qc.cancelQueries({ queryKey: key })
      const prev = qc.getQueryData<RecipeWithNg[]>(key)
      qc.setQueryData<RecipeWithNg[]>(key, (list) =>
        list?.map((r) => (r.id === recipe.id ? { ...r, tags: withFavorite(r.tags, on) } : r)),
      )
      return { prev }
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(key, ctx.prev)
    },
    onSettled: () => qc.invalidateQueries({ queryKey: key }),
  })
}

export * from './client'
export * from './schema'
