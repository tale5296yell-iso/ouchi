import { useCallback, useEffect, useRef, useState } from 'react'

import { createDetector, type Detector, type Engine, isValidJan } from './barcode'

/*
 * バーコードの試し（PR 1-2。roadmap.md の段階1）。暮らしのタブの「試す」に置く。
 * 家にある日用品 10品で、読めた数と時間を確かめる。サーバーには何も送らない。
 * カメラを断ったとき・暗いとき・読めないときは、手入力に進める。
 */
type Read = { id: number; code: string; ms: number; engine: Engine | 'manual' }

let nextId = 1

const button = 'min-h-11 rounded-xl border border-input px-4 font-bold disabled:opacity-50'
const primary =
  'min-h-11 rounded-xl bg-(--tab-strong) px-4 font-bold text-on-strong disabled:opacity-50'
const SLOW_MS = 15_000

function cameraError(e: unknown): string {
  const name = (e as { name?: string })?.name
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'カメラが許可されませんでした。下の欄に数字を入れて進めます（端末の設定から許可もできます）。'
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'カメラが見つかりませんでした。下の欄に数字を入れて進めます。'
  }
  return 'カメラを使えませんでした。下の欄に数字を入れて進めます。'
}

export function BarcodeTrial() {
  const video = useRef<HTMLVideoElement>(null)
  const stream = useRef<MediaStream | null>(null)
  const startedAt = useRef(0)
  const [scanning, setScanning] = useState(false)
  const [engine, setEngine] = useState<Engine | null>(null)
  const [forceZxing, setForceZxing] = useState(false)
  const [torch, setTorch] = useState<boolean | null>(null)
  const [slow, setSlow] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [manual, setManual] = useState('')
  const [reads, setReads] = useState<Read[]>([])

  const stop = useCallback(() => {
    for (const t of stream.current?.getTracks() ?? []) t.stop()
    stream.current = null
    setScanning(false)
    setTorch(null)
  }, [])

  // 画面を離れたらカメラを止める
  useEffect(() => stop, [stop])

  // 読み取りの繰り返し
  useEffect(() => {
    if (!scanning) return
    let alive = true
    let detector: Detector | null = null
    const loop = async () => {
      try {
        detector = await createDetector(forceZxing ? 'zxing' : undefined)
        if (alive) setEngine(detector.engine)
      } catch {
        if (alive) setMessage('読み取りの準備ができませんでした。下の欄に数字を入れてください。')
        return
      }
      while (alive && video.current) {
        const codes = await detector.detect(video.current).catch(() => [])
        const code = codes.find(isValidJan)
        if (code && alive) {
          const ms = Math.round(performance.now() - startedAt.current)
          setReads((r) => [{ id: nextId++, code, ms, engine: detector?.engine ?? 'zxing' }, ...r])
          setMessage(`読めました：${code}（${(ms / 1000).toFixed(1)} 秒）`)
          navigator.vibrate?.(80)
          stop()
          return
        }
        if (performance.now() - startedAt.current > SLOW_MS) setSlow(true)
        await new Promise((r) => setTimeout(r, 150))
      }
    }
    void loop()
    return () => {
      alive = false
    }
  }, [scanning, forceZxing, stop])

  const start = async () => {
    setMessage(null)
    setSlow(false)
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      })
      stream.current = s
      if (video.current) {
        video.current.srcObject = s
        await video.current.play().catch(() => {})
      }
      const caps = s.getVideoTracks()[0]?.getCapabilities?.() as { torch?: boolean } | undefined
      setTorch(caps?.torch ? false : null)
      startedAt.current = performance.now()
      setScanning(true)
    } catch (e) {
      setMessage(cameraError(e))
    }
  }

  const toggleTorch = async () => {
    const track = stream.current?.getVideoTracks()[0]
    if (!track || torch === null) return
    await track
      .applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] })
      .then(() => setTorch(!torch))
      .catch(() => setMessage('ライトを点けられませんでした。'))
  }

  const addManual = () => {
    const code = manual.replace(/\D/g, '')
    if (!isValidJan(code)) {
      setMessage('JAN（8 桁か 13 桁）の数字を確かめてください。')
      return
    }
    setReads((r) => [{ id: nextId++, code, ms: 0, engine: 'manual' }, ...r])
    setManual('')
    setMessage(`入れました：${code}`)
  }

  const scanned = reads.filter((r) => r.engine !== 'manual')
  const avg = scanned.length
    ? (scanned.reduce((s, r) => s + r.ms, 0) / scanned.length / 1000).toFixed(1)
    : null

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-ink/70">
        日用品のバーコード（JAN）を写します。サーバーには何も送りません。
        {engine && `読み取り：${engine === 'native' ? '端末の機能' : 'zxing（wasm）'}`}
      </p>
      <div className={scanning ? 'relative overflow-hidden rounded-xl bg-black' : 'hidden'}>
        <video ref={video} playsInline muted className="aspect-video w-full object-cover" />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-6 top-1/2 h-0.5 bg-red-500/80"
        />
      </div>
      <div className="flex flex-wrap gap-2">
        {scanning ? (
          <button type="button" className={button} onClick={stop}>
            止める
          </button>
        ) : (
          <button type="button" className={primary} onClick={start}>
            {reads.length ? '次を読む' : 'カメラで読む'}
          </button>
        )}
        {scanning && torch !== null && (
          <button type="button" className={button} onClick={toggleTorch}>
            {torch ? 'ライトを消す' : 'ライトを点ける'}
          </button>
        )}
      </div>
      <label className="flex min-h-11 items-center gap-2 self-start text-sm">
        <input
          type="checkbox"
          checked={forceZxing}
          disabled={scanning}
          onChange={(e) => setForceZxing(e.target.checked)}
        />
        zxing（wasm）で読む（比べるとき）
      </label>
      {slow && scanning && (
        <p role="status">
          読めないときは、バーコードを横にして、線に合わせて近づけたり離したりしてください。暗いときはライトを点けてください。下の欄に数字を入れても進めます。
        </p>
      )}
      {message && <p role="status">{message}</p>}
      <div className="flex gap-2">
        <label className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="text-sm font-bold">手で入れる（バーコードの下の数字）</span>
          <input
            inputMode="numeric"
            autoComplete="off"
            className="min-h-11 rounded-xl border border-input bg-card px-3"
            value={manual}
            onChange={(e) => setManual(e.target.value)}
          />
        </label>
        <button type="button" className={`${button} self-end`} onClick={addManual}>
          入れる
        </button>
      </div>
      {reads.length > 0 && (
        <>
          <p className="text-sm">
            読めた数：{scanned.length} 品{avg && `（平均 ${avg} 秒）`}・手入力：
            {reads.length - scanned.length} 品
          </p>
          <ol className="flex flex-col gap-1 text-sm">
            {reads.map((r) => (
              <li key={r.id} className="font-mono">
                {r.code}・
                {r.engine === 'manual' ? '手入力' : `${(r.ms / 1000).toFixed(1)} 秒（${r.engine}）`}
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  )
}
