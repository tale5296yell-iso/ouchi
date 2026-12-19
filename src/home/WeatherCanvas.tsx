import { useEffect, useRef } from 'react'

import { type Layer, WeatherEngine } from './weatherEngine'
import type { Scene } from './weatherScene'

/*
 * 天気の演出を描く2枚の Canvas（奥の層は上空、手前の層は全景）。
 * - 端末の「動きを減らす」設定では、止まった1枚の絵だけを描く
 * - 画面に見えていない間・アプリが裏にある間は描かない（電池を使わない）
 * - 端末の画素の細かさに合わせる（2倍まで）
 */
export function WeatherCanvas({ scene }: { scene: Scene }) {
  const back = useRef<HTMLCanvasElement>(null)
  const front = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvases: [Layer, HTMLCanvasElement | null][] = [
      ['back', back.current],
      ['front', front.current],
    ]
    const box = back.current?.parentElement
    // 通常の配置が効かないと、描画用の高さが親の高さに足され、監視のたびに拡大してしまう。
    if (!box || getComputedStyle(box).position === 'static') return
    const ctxs = canvases
      .map(([layer, c]) => [layer, c?.getContext('2d') ?? null, c] as const)
      .filter((x): x is readonly [Layer, CanvasRenderingContext2D, HTMLCanvasElement] =>
        Boolean(x[1]),
      )
    if (ctxs.length === 0) return
    let engine = new WeatherEngine(scene)
    const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)')

    const fitCanvas = () => {
      const w = box.clientWidth
      const h = box.clientHeight
      // 極端に大きな領域でも描画用の各辺は最大2048画素に収める。
      const dpr = Math.min(window.devicePixelRatio || 1, 2, 2048 / Math.max(w, h, 1))
      for (const [, ctx, c] of ctxs) {
        c.width = Math.round(w * dpr)
        c.height = Math.round(h * dpr)
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      }
      engine.resize(w, h)
    }
    const paint = () => {
      for (const [layer, ctx] of ctxs) engine.draw(ctx, layer)
    }

    let raf: number | null = null
    let last: number | null = null
    let visible = true
    const loop = (now: number) => {
      // 高リフレッシュレートの端末も描画は約30回/秒。進む量は実際の経過時間で決める。
      if (last === null || now - last >= 32) {
        if (last !== null) engine.step(Math.min((now - last) / 1000, 0.05))
        last = now
        paint()
      }
      raf = requestAnimationFrame(loop)
    }
    const stop = () => {
      if (raf !== null) cancelAnimationFrame(raf)
      raf = null
      last = null
    }
    const sync = () => {
      stop()
      if (!visible || document.hidden) return
      fitCanvas()
      // 静止画は初期配置。雨が画面外に飛び出したり、雷が光ったまま止まったりしない。
      if (motion?.matches) paint()
      else raf = requestAnimationFrame(loop)
    }
    const onMotionChange = () => {
      if (motion?.matches) engine = new WeatherEngine(scene)
      sync()
    }
    const io =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver(([e]) => {
            visible = Boolean(e?.isIntersecting)
            sync()
          })
    io?.observe(box)
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(sync)
    ro?.observe(box)
    document.addEventListener('visibilitychange', sync)
    motion?.addEventListener('change', onMotionChange)
    sync()
    return () => {
      stop()
      document.removeEventListener('visibilitychange', sync)
      motion?.removeEventListener('change', onMotionChange)
      io?.disconnect()
      ro?.disconnect()
    }
  }, [scene])

  return (
    <>
      <canvas
        ref={back}
        aria-hidden
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          pointerEvents: 'none',
          zIndex: -20,
        }}
      />
      <canvas
        ref={front}
        aria-hidden
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          pointerEvents: 'none',
          zIndex: 0,
        }}
      />
    </>
  )
}
