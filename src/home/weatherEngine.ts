import { Rain } from './rain'
import type { Scene } from './weatherScene'

/*
 * 天気の粒の動きと描き方（段階U の U-8）。決まった模様の繰り返しにしないため、粒ごとに大きさ・速さ・揺れを
 * でたらめに持たせ、奥（z が小さい）は小さく淡く遅く、手前は大きく濃く速くして奥行きを出す。
 * 奥の層は星・雲など上空に限った演出。雨と雪はどの距離でも地面まで降るので手前の層を使う。
 */

const rand = (a: number, b: number) => a + Math.random() * (b - a)

type Flake = {
  x: number
  y: number
  z: number
  r: number
  speed: number
  swayAmp: number
  swayFreq: number
  phase: number
  alpha: number
}
type Cloud = {
  x: number
  y: number
  z: number
  scale: number
  speed: number
  puffs: [number, number, number][]
}
type Star = { x: number; y: number; r: number; freq: number; phase: number }
type Mote = { x: number; y: number; r: number; speed: number; phase: number; freq: number }

export type Layer = 'back' | 'front'

export class WeatherEngine {
  w = 0
  h = 0
  private scene: Scene
  private rain?: Rain
  private flakes: Flake[] = []
  private clouds: Cloud[] = []
  private stars: Star[] = []
  private motes: Mote[] = []
  private shooting: { x: number; y: number; t: number } | null = null
  private nextShooting = rand(15, 35)
  private flash = 0
  private nextFlash = rand(4, 9)
  private time = 0

  constructor(scene: Scene) {
    if (scene.kind === 'rain' || scene.kind === 'thunder') this.rain = new Rain()
    this.scene = scene
  }

  resize(w: number, h: number) {
    if (this.w === w && this.h === h) return
    this.w = w
    this.h = h
    this.rain?.resize(w, h, this.scene.intensity)
    this.seed()
  }

  /** 面積に合わせた数（390px 幅の欄で、強さ 1 のとき base 個） */
  private count(base: number) {
    return Math.min(
      300,
      Math.round(base * this.scene.intensity * Math.max(0.6, (this.w * this.h) / (350 * 170))),
    )
  }

  private seed() {
    const { kind, night } = this.scene
    if (kind === 'snow')
      this.flakes = Array.from({ length: this.count(127) }, () => this.newFlake(true))
    if (
      kind === 'cloudy' ||
      kind === 'partly' ||
      kind === 'fog' ||
      kind === 'rain' ||
      kind === 'thunder' ||
      kind === 'snow'
    ) {
      const n = kind === 'partly' ? 2 : kind === 'fog' ? 5 : 4
      this.clouds = Array.from({ length: n }, (_, i) =>
        this.newCloud((i / n) * this.w * 1.2 - this.w * 0.1),
      )
    }
    if (night && (kind === 'clear' || kind === 'partly'))
      this.stars = Array.from({ length: 25 }, () => ({
        x: rand(0, this.w),
        y: rand(0, this.h * 0.21),
        r: rand(0.42, 1.16),
        freq: rand(0.4, 1.6),
        phase: rand(0, Math.PI * 2),
      }))
    if (!night && (kind === 'clear' || kind === 'partly'))
      this.motes = Array.from({ length: 16 }, () => this.newMote(true))
  }

  private newFlake(anywhere: boolean): Flake {
    const z = Math.random() ** 1.65
    return {
      x: rand(-0.05 * this.w, 1.05 * this.w),
      y: anywhere ? rand(-this.h * 0.2, this.h) : rand(-30, -6),
      z,
      r: 0.52 + z * 1.95 + rand(-0.1, 0.38),
      speed: 17 + z * 43 + rand(-4, 6),
      swayAmp: 3 + z * 11 + rand(0, 5),
      swayFreq: rand(0.38, 1.1),
      phase: rand(0, Math.PI * 2),
      alpha: rand(0.54, 0.76) + z * 0.21,
    }
  }

  private newCloud(x: number): Cloud {
    const z = Math.random()
    const puffs: [number, number, number][] = Array.from({ length: 6 }, () => [
      rand(-1, 1),
      rand(-0.35, 0.25),
      rand(0.45, 0.9),
    ])
    return {
      x,
      y: this.h * (this.scene.kind === 'fog' ? rand(0.33, 0.83) : rand(0.03, 0.2)),
      z,
      scale: 34 + z * 30,
      speed: 6 + z * 8,
      puffs,
    }
  }

  private newMote(anywhere: boolean): Mote {
    return {
      x: rand(0, this.w),
      y: anywhere ? rand(0, this.h) : this.h + 5,
      r: rand(0.8, 2),
      speed: rand(4, 11),
      phase: rand(0, Math.PI * 2),
      freq: rand(0.3, 0.8),
    }
  }

  /** dt 秒進める */
  step(dt: number) {
    this.time += dt
    const t = this.time
    // 風：ゆっくり強弱が変わる（いつも同じ角度で降らないように）
    const wind = Math.sin(t * 0.21) * 0.6 + Math.sin(t * 0.07 + 1.3) * 0.4
    this.rain?.step(dt, t)
    for (const f of this.flakes) {
      f.y += f.speed * (1 + 0.13 * Math.sin(t * 1.7 + f.phase)) * dt
      // ゆらゆら：粒ごとの揺れ幅（swayAmp px）と周期（swayFreq 回/秒）で左右に揺れ、風で少し流れる
      const w = Math.PI * 2 * f.swayFreq * 0.35
      f.x += (Math.cos(t * w + f.phase) * f.swayAmp * w + wind * 12 * (0.4 + f.z)) * dt
      if (f.y - f.r > this.h) Object.assign(f, this.newFlake(false))
      if (f.x < -10) f.x += this.w + 20
      if (f.x > this.w + 10) f.x -= this.w + 20
    }
    for (const c of this.clouds) {
      c.x += c.speed * dt
      if (c.x > this.w + 2.5 * c.scale) c.x = -2.5 * c.scale
    }
    for (const m of this.motes) {
      m.y -= m.speed * dt
      m.x += Math.sin(t * m.freq + m.phase) * 4 * dt
      if (m.y < -5) Object.assign(m, this.newMote(false))
    }
    if (this.scene.night && this.stars.length) {
      this.nextShooting -= dt
      if (this.nextShooting <= 0) {
        this.shooting = { x: rand(this.w * 0.27, this.w * 0.57), y: rand(0, this.h * 0.07), t: 0 }
        this.nextShooting = rand(18, 40)
      }
      if (this.shooting) {
        this.shooting.t += dt
        if (this.shooting.t > 0.9) this.shooting = null
      }
    }
    if (this.scene.kind === 'thunder') {
      // 光る間隔はでたらめに（目にきつい点滅にしない：ゆっくり明るくなって消える、短い間に続けて光らない）
      this.nextFlash -= dt
      if (this.nextFlash <= 0) {
        this.flash = 1
        this.nextFlash = rand(7, 15)
      }
      this.flash = Math.max(0, this.flash - dt * 1.6)
    }
  }

  draw(ctx: CanvasRenderingContext2D, layer: Layer) {
    const { night } = this.scene
    ctx.clearRect(0, 0, this.w, this.h)

    if (layer === 'back') {
      this.drawLight(ctx)
      this.drawStars(ctx)
    }
    if (layer === 'back' || this.scene.kind === 'fog') {
      for (const c of this.clouds) this.drawCloud(ctx, c)
    }

    if (layer === 'front') {
      this.rain?.draw(ctx, night)
      if (this.flakes.length) this.drawSnow(ctx)
      for (const m of this.motes) {
        const a = 0.25 + 0.35 * (0.5 + 0.5 * Math.sin(this.time * m.freq * 2 + m.phase))
        const g = ctx.createRadialGradient(m.x, m.y, 0, m.x, m.y, m.r * 3)
        g.addColorStop(0, `rgba(255,248,225,${a})`)
        g.addColorStop(1, 'rgba(255,248,225,0)')
        ctx.fillStyle = g
        ctx.beginPath()
        ctx.arc(m.x, m.y, m.r * 3, 0, Math.PI * 2)
        ctx.fill()
      }
      if (this.flash > 0) {
        // ゆっくり消える、空の上の方からのやわらかい光
        const a = this.flash ** 2 * 0.32
        const g = ctx.createLinearGradient(0, 0, 0, this.h)
        g.addColorStop(0, `rgba(245,248,255,${a})`)
        g.addColorStop(1, `rgba(245,248,255,${a * 0.3})`)
        ctx.fillStyle = g
        ctx.fillRect(0, 0, this.w, this.h)
      }
    }
  }

  private drawSnow(ctx: CanvasRenderingContext2D) {
    ctx.save()
    ctx.fillStyle = '#fff'
    for (const f of this.flakes) {
      // 雪片が少し回ると明るさが変わり、着地する前に積もった雪になじむ。
      const fade = Math.min(1, (this.h - f.y) / 12)
      if (fade <= 0) continue
      ctx.globalAlpha = f.alpha * fade * (0.9 + 0.1 * Math.sin(this.time * 3 + f.phase))
      ctx.beginPath()
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2)
      ctx.fill()
      // 近い粒だけ輪郭に淡いにじみを加える。
      if (f.z > 0.62) {
        ctx.globalAlpha *= 0.22
        ctx.beginPath()
        ctx.arc(f.x, f.y, f.r * 1.55, 0, Math.PI * 2)
        ctx.fill()
      }
    }
    ctx.restore()
  }

  private drawLight(ctx: CanvasRenderingContext2D) {
    const { kind, night } = this.scene
    if (night || (kind !== 'clear' && kind !== 'partly')) return
    // 右上からのやわらかい光。ゆっくり息をするように強さが変わる
    const breathe = 0.68 + 0.32 * Math.sin(this.time * 0.82)
    const cx = this.w * (0.76 + 0.1 * Math.sin(this.time * 0.38))
    const cy = -this.h * 0.06
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, this.h * 1.2)
    g.addColorStop(0, `rgba(255,246,214,${0.55 * breathe})`)
    g.addColorStop(0.45, `rgba(255,246,214,${0.18 * breathe})`)
    g.addColorStop(1, 'rgba(255,246,214,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, this.w, this.h)
  }

  private drawStars(ctx: CanvasRenderingContext2D) {
    for (const s of this.stars) {
      const a = 0.13 + 0.87 * (0.5 + 0.5 * Math.sin(this.time * s.freq * 2 + s.phase))
      if (s.r > 0.88) {
        ctx.fillStyle = `rgba(205,230,255,${0.19 * a ** 2})`
        ctx.beginPath()
        ctx.arc(s.x, s.y, 3.1 * s.r, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.fillStyle = `rgba(255,250,235,${a})`
      ctx.beginPath()
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2)
      ctx.fill()
    }
    if (this.shooting) {
      const p = this.shooting.t / 0.9
      const x = this.shooting.x + p * 90
      const y = this.shooting.y + p * 35
      const g = ctx.createLinearGradient(x - 40, y - 16, x, y)
      g.addColorStop(0, 'rgba(255,250,235,0)')
      g.addColorStop(1, `rgba(255,250,235,${(1 - p) * 0.8})`)
      ctx.strokeStyle = g
      ctx.lineWidth = 1.2
      ctx.beginPath()
      ctx.moveTo(x - 40, y - 16)
      ctx.lineTo(x, y)
      ctx.stroke()
    }
  }

  private drawCloud(ctx: CanvasRenderingContext2D, c: Cloud) {
    const { kind, night } = this.scene
    const base = night
      ? '150,165,190'
      : kind === 'rain' || kind === 'thunder'
        ? '236,240,242'
        : '255,255,255'
    const fog = kind === 'fog'
    const density = fog ? 0.15 : kind === 'partly' ? 0.28 : kind === 'cloudy' ? 0.18 : 0.08
    const alpha = density * (0.6 + c.z * 0.4)
    // 霧は低く横に広げ、雲は上空をゆっくり流す。
    ctx.save()
    ctx.translate(c.x, c.y + 4 * Math.sin(this.time * 0.65 + c.z * 6))
    ctx.scale(1.35, fog ? 0.46 : 0.63)
    for (const [dx, dy, s] of c.puffs) {
      const x = dx * c.scale
      const y = dy * c.scale
      const r = s * c.scale
      const g = ctx.createRadialGradient(x, y, 0, x, y, r)
      g.addColorStop(0, `rgba(${base},${alpha})`)
      g.addColorStop(0.6, `rgba(${base},${alpha * 0.55})`)
      g.addColorStop(1, `rgba(${base},0)`)
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
  }

  /** 粒の数（テスト用） */
  get counts() {
    return {
      drops: this.rain?.count ?? 0,
      flakes: this.flakes.length,
      clouds: this.clouds.length,
      stars: this.stars.length,
    }
  }
}
