import { useCallback, useState } from 'react'

/*
 * 本文の大きさ（16px・17px）。端末ごとに localStorage に覚える。
 * 描く前の当て方は index.html の小さなスクリプト（キーを揃える）。
 */
export type TextSize = '16' | '17'

export const TEXT_SIZE_KEY = 'ouchi:text-size'

export function readTextSize(): TextSize {
  try {
    return localStorage.getItem(TEXT_SIZE_KEY) === '17' ? '17' : '16'
  } catch {
    return '16'
  }
}

export function applyTextSize(size: TextSize): void {
  document.documentElement.dataset.textSize = size
  try {
    localStorage.setItem(TEXT_SIZE_KEY, size)
  } catch {
    // 保存できない（プライベートブラウズなど）ときは、この画面の間だけ当てる
  }
}

export function useTextSize(): [TextSize, (size: TextSize) => void] {
  const [size, setSize] = useState<TextSize>(readTextSize)
  const change = useCallback((next: TextSize) => {
    applyTextSize(next)
    setSize(next)
  }, [])
  return [size, change]
}
