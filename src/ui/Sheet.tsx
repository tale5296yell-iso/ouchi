import { X } from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

/*
 * 下から開くシート（段階U2 の U2-3。docs/plans/home-u2.md の 9章）。
 * - 開く・閉じる動きは 0.26秒（下からの移動と背景の暗転）。動きを減らす設定では、動きを付けずにすぐ出し入れする
 * - 開くと履歴を1つ積み、端末の戻る操作で閉じる。閉じるボタン・背景・Esc・下へのスワイプも、戻る操作として閉じる
 *   （積んだ履歴を戻すので、閉じた後に履歴が残らない。移った先で置き換えたときは積んだ履歴ごと消える）
 * - 開いている間は後ろの画面を固定し（位置は動かさない）、後ろを inert にして読み上げ・操作をシートの中だけにする
 */

const MOTION_MS = 260

const reducedMotion = () =>
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

type Phase = 'enter' | 'open' | 'leave'

export function Sheet({
  open,
  onClose,
  labelledBy,
  tone,
  reuseHistoryEntry = false,
  stickyActions = false,
  children,
}: {
  open: boolean
  onClose: () => void
  /** シートの見出しの id（読み上げの名前） */
  labelledBy: string
  /** シートの面に付ける印（中身の種類ごとの色。src/index.css の sheet-tone-*） */
  tone?: string
  /** ホームから入力へ移るなど、シートのために積んだ履歴が既にある場合はそれを使う */
  reuseHistoryEntry?: boolean
  /** 保存ボタンが下端に固定されるときは余白をボタン側で持つ */
  stickyActions?: boolean
  children: ReactNode
}) {
  const [shown, setShown] = useState(open)
  const [phase, setPhase] = useState<Phase>('enter')
  const motion = !reducedMotion()
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  // 開く・閉じるの動き
  useEffect(() => {
    if (open) {
      setShown(true)
      if (!motion) {
        setPhase('open')
        return
      }
      setPhase('enter')
      const id = requestAnimationFrame(() => requestAnimationFrame(() => setPhase('open')))
      return () => cancelAnimationFrame(id)
    }
    if (!motion) {
      setShown(false)
      return
    }
    setPhase('leave')
    const id = setTimeout(() => setShown(false), MOTION_MS)
    return () => clearTimeout(id)
  }, [open, motion])

  // 履歴：開いたら1つ積み、戻る操作で閉じる
  const sheetId = useId()
  const pushed = useRef(false)
  const active = useRef(false)
  const release = useCallback(() => {
    if (!pushed.current) return
    pushed.current = false
    // 別の画面・別のシートが最上位なら、それを戻してはいけない。
    if (window.history.state?.ouchiSheetId === sheetId) window.history.back()
  }, [sheetId])
  useEffect(() => {
    if (!open) return
    active.current = true
    if (!pushed.current) {
      const state = { ...window.history.state, ouchiSheet: true, ouchiSheetId: sheetId }
      if (reuseHistoryEntry) window.history.replaceState(state, '')
      else window.history.pushState(state, '')
      pushed.current = true
    }
    const onPop = () => {
      pushed.current = false
      onCloseRef.current()
    }
    window.addEventListener('popstate', onPop)
    return () => {
      window.removeEventListener('popstate', onPop)
      active.current = false
      // 共有縮小などで直接破棄された場合も履歴を片付ける。StrictMode の再設定は除く。
      queueMicrotask(() => {
        if (!active.current) release()
      })
    }
  }, [open, sheetId, release, reuseHistoryEntry])

  // 後ろの画面の固定（位置を保つ）と、読み上げをシートの中だけに
  useEffect(() => {
    if (!shown) return
    const y = window.scrollY
    const path = window.location.pathname
    const body = document.body.style
    const before = { position: body.position, top: body.top, width: body.width }
    body.position = 'fixed'
    body.top = `-${y}px`
    body.width = '100%'
    const root = document.getElementById('root')
    root?.setAttribute('inert', '')
    root?.setAttribute('aria-hidden', 'true')
    return () => {
      body.position = before.position
      body.top = before.top
      body.width = before.width
      root?.removeAttribute('inert')
      root?.removeAttribute('aria-hidden')
      // シートから別の画面へ移ったときは、移った先の位置（先頭）を変えない
      if (window.location.pathname === path) window.scrollTo(0, y)
    }
  }, [shown])

  // 開いたらシートに、閉じたら開いた所に、手元を移す
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!shown) return
    const opener = document.activeElement as HTMLElement | null
    panel.current?.focus({ preventScroll: true })
    return () => opener?.focus?.({ preventScroll: true })
  }, [shown])

  // 下へのスワイプで閉じる（つまみと見出しの所から）
  const [drag, setDrag] = useState(0)
  const startY = useRef<number | null>(null)

  if (!shown) return null
  const visible = phase === 'open'
  return createPortal(
    <div className="fixed inset-0 z-40">
      <div
        aria-hidden
        onClick={release}
        className={`sheet-backdrop absolute inset-0 bg-[#13241f]/45 ${motion ? 'sheet-motion' : ''} ${
          visible ? 'opacity-100' : 'opacity-0'
        }`}
      />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        tabIndex={-1}
        onKeyDown={(e) => {
          if (e.key === 'Escape') release()
        }}
        // 位置は transform だけで動かす（Tailwind の translate-y は translate を使うので、動きの対象とずれる）
        style={drag > 0 ? { transform: `translateY(${drag}px)`, transition: 'none' } : undefined}
        className={`sheet-panel absolute inset-x-0 bottom-0 mx-auto flex max-h-[88dvh] max-w-md flex-col overflow-hidden rounded-t-[1.75rem] bg-paper text-ink shadow-[0_-12px_32px_#14302824] outline-none ${tone ?? ''} ${
          motion ? 'sheet-motion' : ''
        } ${visible ? 'is-open' : ''}`}
      >
        {/* つまみの所：ブラウザーのスクロールに取られないよう touch-action を止め、指を捕まえて追う */}
        <div
          className="sheet-grip relative flex min-h-12 shrink-0 cursor-grab justify-center pt-2.5 pb-1"
          onPointerDown={(e) => {
            if ((e.target as HTMLElement).closest('button')) return
            startY.current = e.clientY
            e.currentTarget.setPointerCapture?.(e.pointerId)
          }}
          onPointerMove={(e) => {
            if (startY.current !== null) setDrag(Math.max(0, e.clientY - startY.current))
          }}
          onPointerUp={(e) => {
            const moved = startY.current === null ? 0 : e.clientY - startY.current
            startY.current = null
            setDrag(0)
            if (moved > 90) release()
          }}
          onPointerCancel={() => {
            startY.current = null
            setDrag(0)
          }}
        >
          <span aria-hidden className="h-[5px] w-10 rounded-full bg-input" />
          <button
            type="button"
            onClick={release}
            aria-label="閉じる"
            className="absolute top-2 right-3 grid size-11 place-items-center rounded-full text-muted-foreground active:bg-ink/5"
          >
            <span className="grid size-8 place-items-center rounded-full bg-muted">
              <X aria-hidden className="size-[1.05rem]" strokeWidth={2.4} />
            </span>
          </button>
        </div>
        <div
          className={`overflow-y-auto overscroll-contain px-5 pt-1 ${stickyActions ? 'scroll-pb-32' : 'pb-[calc(1.5rem+env(safe-area-inset-bottom))]'}`}
        >
          {children}
        </div>
      </div>
    </div>,
    document.body,
  )
}
