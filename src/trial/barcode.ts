/*
 * バーコードの読み取り（PR 1-2 の試し）。
 * - 端末に BarcodeDetector があり EAN-13 を読めるなら、それを使う（Android の Chrome など）
 * - 無ければ zxing の wasm 版（iPhone の Safari など）。wasm はこのアプリから配る（外の CDN に取りに行かない）
 * 読めた値は JAN のチェックデジットで確かめ、読み違いを捨てる。
 */
export type Engine = 'native' | 'zxing'

export type Detector = {
  engine: Engine
  detect: (source: HTMLVideoElement) => Promise<string[]>
}

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'] as const

/** JAN（EAN-13・EAN-8）と UPC-A のチェックデジットが合うか */
export function isValidJan(code: string): boolean {
  if (!/^(\d{8}|\d{12}|\d{13})$/.test(code)) return false
  const digits = [...code].map(Number)
  const check = digits.pop() as number
  // 右から数えて奇数番目（チェックデジットを除く）に3を掛ける
  const sum = digits.reverse().reduce((s, d, i) => s + d * (i % 2 === 0 ? 3 : 1), 0)
  return (10 - (sum % 10)) % 10 === check
}

type NativeDetector = {
  detect: (source: CanvasImageSource) => Promise<{ rawValue: string }[]>
}
type NativeDetectorClass = {
  new (opts: { formats: string[] }): NativeDetector
  getSupportedFormats: () => Promise<string[]>
}

export async function nativeAvailable(): Promise<boolean> {
  const BD = (globalThis as { BarcodeDetector?: NativeDetectorClass }).BarcodeDetector
  if (!BD) return false
  try {
    return (await BD.getSupportedFormats()).includes('ean_13')
  } catch {
    return false
  }
}

async function nativeDetector(): Promise<Detector> {
  const BD = (globalThis as unknown as { BarcodeDetector: NativeDetectorClass }).BarcodeDetector
  const supported = await BD.getSupportedFormats()
  const d = new BD({ formats: FORMATS.filter((f) => supported.includes(f)) })
  return {
    engine: 'native',
    detect: async (video) => (await d.detect(video)).map((r) => r.rawValue),
  }
}

async function zxingDetector(): Promise<Detector> {
  // 使うときだけ読み込む（wasm は約 1MB）
  const [{ readBarcodes, prepareZXingModule }, { default: wasmUrl }] = await Promise.all([
    import('zxing-wasm/reader'),
    import('zxing-wasm/reader/zxing_reader.wasm?url'),
  ])
  prepareZXingModule({
    overrides: {
      locateFile: (path: string, prefix: string) =>
        path.endsWith('.wasm') ? wasmUrl : prefix + path,
    },
  })
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  return {
    engine: 'zxing',
    detect: async (video) => {
      if (!ctx || !video.videoWidth) return []
      // 処理を軽くするため、長い辺を 1280px までに縮める
      const scale = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight))
      canvas.width = Math.round(video.videoWidth * scale)
      canvas.height = Math.round(video.videoHeight * scale)
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
      const results = await readBarcodes(ctx.getImageData(0, 0, canvas.width, canvas.height), {
        formats: ['EAN13', 'EAN8', 'UPCA', 'UPCE'],
        tryHarder: true,
        maxNumberOfSymbols: 1,
      })
      return results.filter((r) => r.isValid).map((r) => r.text)
    },
  }
}

/** 使う読み取りを決める。prefer で zxing を強制できる（Android で比べるため） */
export async function createDetector(prefer?: Engine): Promise<Detector> {
  if (prefer !== 'zxing' && (await nativeAvailable())) return nativeDetector()
  return zxingDetector()
}
