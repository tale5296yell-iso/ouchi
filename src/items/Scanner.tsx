import { useCallback, useEffect, useId, useRef, useState } from 'react'

import { createDetector, type Detector } from '@/trial/barcode'
import { Button, Note } from '@/ui/ui'
import { isValidJan } from './jan'

/*
 * バーコード（JAN）の読み取り（段階5の 5-3）。段階1の試し（src/trial/）の読み取りを使う。
 * - 端末に BarcodeDetector があればそれ、無ければ zxing の wasm 版（アプリから配る）
 * - カメラを断ったとき・暗いとき・読めないときは、手入力で進める
 * - 読めた数字を onCode に渡すだけ。サーバーへの送信・在庫の変更はしない（呼ぶ側が品目を開く・紐づける）
 */
const SLOW_MS = 12_000

function cameraError(e: unknown): string {
  const name = (e as { name?: string })?.name
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'カメラが許可されませんでした。下の欄にバーコードの数字を入れてください（端末の設定から許可もできます）。'
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'カメラが見つかりませんでした。下の欄にバーコードの数字を入れてください。'
  }
  return 'カメラを使えませんでした。下の欄にバーコードの数字を入れてください。'
}

export function Scanner({
  onCode,
  onClose,
  title = 'バーコードを読む',
}: {
  onCode: (jan: string) => void
  onClose: () => void
  title?: string
}) {
  const video = useRef<HTMLVideoElement>(null)
  const stream = useRef<MediaStream | null>(null)
  const startedAt = useRef(0)
  const [scanning, setScanning] = useState(false)
  const [torch, setTorch] = useState<boolean | null>(null)
  const [slow, setSlow] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [manual, setManual] = useState('')
  const uid = useId()

  /** 起動の世代。止めるたびに進め、起動を待っている間に止めた（閉じた）ときは、後から届いた映像をすぐ止める */
  const generation = useRef(0)
  /** 画面に出ているか（閉じた後に届いた映像を使わない） */
  const mounted = useRef(true)
  /** 起動を待っている途中か（重ねて起動しない） */
  const starting = useRef(false)
  const [startingView, setStartingView] = useState(false)

  const stop = useCallback(() => {
    generation.current++
    // 待っている途中の起動は、届いたときに世代が違うので自分で止まる。次の起動は受け付ける
    starting.current = false
    setStartingView(false)
    for (const t of stream.current?.getTracks() ?? []) t.stop()
    stream.current = null
    setScanning(false)
    setTorch(null)
  }, [])

  // 画面を離れたらカメラを止める
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      stop()
    }
  }, [stop])

  useEffect(() => {
    if (!scanning) return
    let alive = true
    let detector: Detector | null = null
    const loop = async () => {
      try {
        detector = await createDetector()
      } catch {
        if (alive) setMessage('読み取りの準備ができませんでした。下の欄に数字を入れてください。')
        return
      }
      while (alive && video.current) {
        const codes = await detector.detect(video.current).catch(() => [])
        const code = codes.find(isValidJan)
        if (code && alive) {
          navigator.vibrate?.(80)
          stop()
          onCode(code)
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
  }, [scanning, stop, onCode])

  const start = async () => {
    // 起動を待っている途中・映っている間は、重ねて起動しない（映像が2つになり、片方が止まらなくなる）
    if (starting.current || stream.current) return
    starting.current = true
    setStartingView(true)
    setMessage(null)
    setSlow(false)
    const mine = generation.current
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      })
      // 許可を待っている間に閉じた・止めたときは、届いた映像をすぐ止めて使わない
      if (!mounted.current || mine !== generation.current) {
        for (const t of s.getTracks()) t.stop()
        return
      }
      starting.current = false
      setStartingView(false)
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
      if (mine === generation.current) {
        starting.current = false
        if (mounted.current) {
          setStartingView(false)
          setMessage(cameraError(e))
        }
      }
    }
  }

  // 開いたらすぐカメラを使う
  // biome-ignore lint/correctness/useExhaustiveDependencies: 開いた時に1回だけ
  useEffect(() => {
    if (typeof navigator.mediaDevices?.getUserMedia === 'function') void start()
    else setMessage('この端末ではカメラを使えません。下の欄にバーコードの数字を入れてください。')
  }, [])

  const toggleTorch = async () => {
    const track = stream.current?.getVideoTracks()[0]
    if (!track || torch === null) return
    await track
      .applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] })
      .then(() => setTorch(!torch))
      .catch(() => setMessage('ライトを点けられませんでした。'))
  }

  const submitManual = () => {
    const code = manual.replace(/\D/g, '')
    if (!isValidJan(code)) {
      setMessage('バーコードの下の数字（8 桁か 13 桁）を確かめてください。')
      return
    }
    stop()
    onCode(code)
  }

  return (
    <div className="ui-card flex flex-col gap-3 p-4">
      <p className="font-bold font-heading text-lg">{title}</p>
      <div className={scanning ? 'relative overflow-hidden rounded-xl bg-black' : 'hidden'}>
        <video ref={video} playsInline muted className="aspect-video w-full object-cover" />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-6 top-1/2 h-0.5 bg-red-500/80"
        />
      </div>
      {scanning && <Note>バーコードを横にして、赤い線に合わせてください。</Note>}
      {slow && scanning && (
        <p role="status" className="text-sm">
          読めないときは、近づけたり離したりしてください。暗いときはライトを点けてください。下の欄に数字を入れても進めます。
        </p>
      )}
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {!scanning && (
          <Button onClick={start} disabled={startingView}>
            {startingView ? 'カメラを起動しています…' : 'カメラで読む'}
          </Button>
        )}
        {scanning && torch !== null && (
          <Button variant="plain" onClick={toggleTorch}>
            {torch ? 'ライトを消す' : 'ライトを点ける'}
          </Button>
        )}
        <Button
          variant="plain"
          onClick={() => {
            stop()
            onClose()
          }}
        >
          やめる
        </Button>
      </div>
      <div className="flex items-end gap-2">
        <label className="flex min-w-0 flex-1 flex-col gap-1" htmlFor={`${uid}-jan`}>
          <span className="font-semibold text-sm">数字で入れる</span>
          <input
            id={`${uid}-jan`}
            inputMode="numeric"
            autoComplete="off"
            className="ui-field"
            value={manual}
            onChange={(e) => setManual(e.target.value)}
            placeholder="4901234567894"
          />
        </label>
        <Button variant="soft" onClick={submitManual}>
          決める
        </Button>
      </div>
    </div>
  )
}
