import { useEffect, useRef } from 'react'

import { type Layer, WeatherEngine } from './weatherEngine'
import type { Scene } from './weatherScene'

/*
 * 天気の演出を描く2枚の Canvas（奥の層は家の絵の後ろ、手前の層は家の絵の前。段階U の U-8）。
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
    const engine = new WeatherEngine(scene)
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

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
    fitCanvas()
    if (reduce) {
      // 動かさない：少し進めた位置で1枚だけ描く
      engine.step(1.5)
      paint()
    }

    let raf = 0
    let last = 0
    let visible = true
    const loop = (now: number) => {
      const dt = last ? Math.min((now - last) / 1000, 0.05) : 0
      last = now
      engine.step(dt)
      paint()
      raf = requestAnimationFrame(loop)
    }
    const start = () => {
      if (reduce || raf || !visible) return
      last = 0
      raf = requestAnimationFrame(loop)
    }
    const stop = () => {
      cancelAnimationFrame(raf)
      raf = 0
    }
    const io =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver(([e]) => {
            visible = Boolean(e?.isIntersecting)
            if (visible) start()
            else stop()
          })
    io?.observe(box)
    const ro =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => {
            fitCanvas()
            if (reduce) paint()
          })
    ro?.observe(box)
    start()
    return () => {
      stop()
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
