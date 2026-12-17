import { type MouseEvent, type PointerEvent, type TouchEvent, useRef } from 'react'

import { suppressTabSwipe } from '@/kondate/lib/useTabSwipe'

/*
 * 長押し（PC は右クリックでも）。目に見える「⋯」メニューの近道として使う（隠れた操作だけに頼らない）。
 * - 押したまま約0.5秒で onLongPress。指が動いたら（スクロールなど）やめる
 * - 長押しのあとに続く「クリック」は打ち消す（買い物の行なら、チェックが切り替わらないように）
 */
const DELAY_MS = 500
const MOVE_TOLERANCE = 10

export function useLongPress(onLongPress: () => void) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const start = useRef<{ x: number; y: number } | null>(null)
  const fired = useRef(false)

  const clear = () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    start.current = null
  }

  const fire = () => {
    fired.current = true
    suppressTabSwipe()
    navigator.vibrate?.(10)
    onLongPress()
  }

  return {
    onPointerDown(e: PointerEvent) {
      if (e.pointerType === 'mouse' && e.button !== 0) return
      fired.current = false
      clear()
      start.current = { x: e.clientX, y: e.clientY }
      timer.current = setTimeout(() => {
        timer.current = null
        fire()
      }, DELAY_MS)
    },
    onPointerMove(e: PointerEvent) {
      if (!start.current) return
      if (Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > MOVE_TOLERANCE) {
        clear()
      }
    },
    onPointerUp: clear,
    onPointerCancel: clear,
    onPointerLeave: clear,
    // スワイプやスクロールのとき、ブラウザによってはポインターの続きが届かないので、タッチでも見る
    onTouchMove(e: TouchEvent) {
      const t = e.touches[0]
      if (!start.current || !t) return
      if (Math.hypot(t.clientX - start.current.x, t.clientY - start.current.y) > MOVE_TOLERANCE) {
        clear()
      }
    },
    onTouchEnd: clear,
    onTouchCancel: clear,
    onContextMenu(e: MouseEvent) {
      e.preventDefault()
      // Android は長押しでも contextmenu が来る。タイマーで開いたあとなら二度は開かない
      if (fired.current) return
      clear()
      fire()
    },
    onClickCapture(e: MouseEvent) {
      if (!fired.current) return
      fired.current = false
      e.preventDefault()
      e.stopPropagation()
    },
  }
}
