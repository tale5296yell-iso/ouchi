import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { withFavorite } from '@/kondate/lib/recipeTags'
import { ApiError } from './client'
import type { NgFood, RecipeInput, RecipeWithNg } from './schema'

/*
 * こんだての画面から使う API（/api/kondate/*）。ログインはおうちの Cookie。
 * 旧 kondate-ui の mock のアダプタは持ち込まない（公開の版は本物の API だけ。4.12）。
 * K-1 はレシピと、その表示に要る設定（NG 食材と人数）だけ。
 */

const TIMEOUT_MS = 15_000

type ErrorBody = { error?: { code?: string; message?: string } }

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api/kondate${path}`, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch {
    throw new ApiError(
      'サーバーに接続できませんでした。電波のある所でもう一度お試しください',
      'network',
    )
  }
  if (res.ok) return (await res.json()) as T
  const err = ((await res.json().catch(() => null)) as ErrorBody | null)?.error
  if (res.status === 401) throw new ApiError(err?.message ?? 'ログインしてください', 'unauthorized')
  if (err?.code === 'kondate_closed') throw new ApiError(err.message ?? '', 'closed')
  throw new ApiError(err?.message ?? 'サーバーでエラーが起きました', 'server')
}

export type KondateStatus = { enabled: boolean; ngConfirmed: boolean }
export type KondateHousehold = {
  ngFoods: NgFood[]
  noNgFoodsConfirmed: boolean
  memberCount: number
}

export const queryKeys = {
  status: ['kondate', 'status'] as const,
  household: ['kondate', 'household'] as const,
  recipes: ['kondate', 'recipes'] as const,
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

export function useRecipes() {
  return useQuery({
    queryKey: queryKeys.recipes,
    queryFn: () => request<RecipeWithNg[]>('GET', '/recipes'),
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
    mutationFn: (v: { id: string; recipe: RecipeInput }) =>
      request<RecipeWithNg>('PUT', `/recipes/${encodeURIComponent(v.id)}`, v.recipe),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.recipes }),
  })
}

export function useDeleteRecipe() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) =>
      request<{ ok: true }>('DELETE', `/recipes/${encodeURIComponent(id)}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.recipes }),
  })
}

/** お気に入りを付ける・外す（家族で共有。押した瞬間に画面へ反映し、失敗したら戻す） */
export function useToggleFavorite() {
  const qc = useQueryClient()
  const key = queryKeys.recipes
  return useMutation({
    mutationFn: ({ recipe, on }: { recipe: RecipeWithNg; on: boolean }) => {
      const { id, ngMatches: _ng, useCount: _uses, ...rest } = recipe
      return request<RecipeWithNg>('PUT', `/recipes/${encodeURIComponent(id)}`, {
        ...rest,
        tags: withFavorite(rest.tags, on),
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
