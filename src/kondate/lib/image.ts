import type { RecipeImage } from '@/kondate/api/schema'

/*
 * 写真を、AI に送れる大きさに縮めて base64 にする（端末の中で行う）。
 * 長い辺を 1568px までにする（それより大きくしても読み取りは良くならず、料金と時間が増えるため）。
 */
const MAX_EDGE = 1568

export async function prepareRecipeImage(file: File): Promise<{ image: RecipeImage; url: string }> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height))
  const width = Math.round(bitmap.width * scale)
  const height = Math.round(bitmap.height * scale)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('写真を読み込めませんでした')
  ctx.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()
  const url = canvas.toDataURL('image/jpeg', 0.85)
  const data = url.slice(url.indexOf(',') + 1)
  return { image: { mediaType: 'image/jpeg', data }, url }
}
