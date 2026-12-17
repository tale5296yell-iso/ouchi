/*
 * 写真を送る前に端末で整える（4-0）。
 * - 長い辺を 1600px（サムネイルは 320px）までに縮め、JPEG で描き直す
 * - 描き直すと、撮った場所・機種などの情報（EXIF）は付かない（canvas の書き出しは画素だけ）
 * - 向きは createImageBitmap の imageOrientation: 'from-image' で写真どおりに直してから描く
 */

export const MAX_SIDE = 1600
export const THUMB_SIDE = 320

/** 縮めた大きさ（はみ出さなければそのまま） */
export function fitSize(w: number, h: number, max: number): { w: number; h: number } {
  const scale = Math.min(1, max / Math.max(w, h))
  return { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)) }
}

async function draw(bitmap: ImageBitmap, max: number, quality: number): Promise<Blob> {
  const { w, h } = fitSize(bitmap.width, bitmap.height, max)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('この端末では写真を整えられませんでした')
  ctx.drawImage(bitmap, 0, 0, w, h)
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', quality))
  if (!blob) throw new Error('この端末では写真を整えられませんでした')
  return blob
}

/** 送る形にする：縮めた本体とサムネイル（どちらも EXIF なしの JPEG） */
export async function prepareImage(file: File): Promise<{ file: File; thumb: File }> {
  if (!file.type.startsWith('image/')) throw new Error('写真を選んでください')
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  try {
    const [main, small] = await Promise.all([
      draw(bitmap, MAX_SIDE, 0.82),
      draw(bitmap, THUMB_SIDE, 0.7),
    ])
    return {
      file: new File([main], 'photo.jpg', { type: 'image/jpeg' }),
      thumb: new File([small], 'thumb.jpg', { type: 'image/jpeg' }),
    }
  } finally {
    bitmap.close()
  }
}
