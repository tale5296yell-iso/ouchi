import type { Scene } from './weatherScene'

/*
 * 天気の粒の動きと描き方（段階U の U-8）。決まった模様の繰り返しにしないため、粒ごとに大きさ・速さ・揺れを
 * でたらめに持たせ、奥（z が小さい）は小さく淡く遅く、手前は大きく濃く速くして奥行きを出す。
 * 奥の層（z < 0.5）は家の絵の後ろ、手前の層は家の絵の前に描く（WeatherCanvas.tsx）。
 */

const rand = (a: number, b: number) => a + Math.random() * (b - a)

type Drop = { x: number; y: number; z: number; len: number; speed: number; alpha: number }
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
type Splash = { x: number; y: number; t: number; z: number }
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
  private drops: Drop[] = []
  private flakes: Flake[] = []
  private splashes: Splash[] = []
  private clouds: Cloud[] = []
  private stars: Star[] = []
  private motes: Mote[] = []
  private shooting: { x: number; y: number; t: number } | null = null
  private nextShooting = rand(15, 35)
  private flash = 0
  private nextFlash = rand(4, 9)
  private time = 0
  /** 今の雨の傾き（風で変わる。動きと描き方でそろえる） */
  private slant = -0.08

  constructor(scene: Scene) {
    this.scene = scene
  }

  resize(w: number, h: number) {
    const first = this.w === 0
    this.w = w
    this.h = h
    if (first) this.seed()
  }

  /** 面積に合わせた数（390px 幅の欄で、強さ 1 のとき base 個） */
  private count(base: number) {
    return Math.round(base * this.scene.intensity * Math.max(0.6, (this.w * this.h) / (350 * 170)))
  }

  private seed() {
    const { kind, night } = this.scene
    if (kind === 'rain' || kind === 'thunder')
      // しとしと降る雨（いそ、2026-12-17：豪雨に見えないように）。強い雨・雷雨は強さに合わせて少し増える
      this.drops = Array.from({ length: this.count(80) }, () => this.newDrop(true))
    if (kind === 'snow')
      this.flakes = Array.from({ length: this.count(110) }, () => this.newFlake(true))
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
      this.stars = Array.from({ length: 34 }, () => ({
        x: rand(0, this.w),
        y: rand(0, this.h * 0.75),
        r: rand(0.4, 1.4),
        freq: rand(0.4, 1.6),
        phase: rand(0, Math.PI * 2),
      }))
    if (!night && (kind === 'clear' || kind === 'partly'))
      this.motes = Array.from({ length: 16 }, () => this.newMote(true))
  }

  private newDrop(anywhere: boolean): Drop {
    const z = Math.random() ** 0.8
    return {
      x: rand(-0.1 * this.w, 1.1 * this.w),
      y: anywhere ? rand(-this.h, this.h) : rand(-this.h * 0.4, -10),
      z,
      len: 5 + z * 9 + rand(-1.5, 2.5),
      speed: 150 + z * 230 + rand(-25, 35),
      alpha: 0.15 + z * 0.35,
    }
  }

  private newFlake(anywhere: boolean): Flake {
    const z = Math.random()
    return {
      x: rand(-0.05 * this.w, 1.05 * this.w),
      y: anywhere ? rand(-this.h * 0.2, this.h) : rand(-30, -6),
      z,
      r: 0.65 + z * 1.95 + rand(-0.2, 0.4),
      speed: 14 + z * 34 + rand(-4, 6),
      swayAmp: 6 + z * 16 + rand(0, 8),
      swayFreq: rand(0.25, 0.9),
      phase: rand(0, Math.PI * 2),
      alpha: 0.45 + z * 0.5,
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
      y: rand(this.h * 0.05, this.h * 0.45),
      z,
      scale: 34 + z * 30,
      speed: 3 + z * 7,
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
    const slant = -0.08 + wind * 0.04
    this.slant = slant
    for (const d of this.drops) {
      d.y += d.speed * dt
      d.x += d.speed * slant * dt
      if (d.y - d.len > this.h) {
        // 手前の粒だけ、地面のあたりで小さく跳ねる
        if (d.z > 0.85 && Math.random() < 0.2)
          this.splashes.push({ x: d.x, y: rand(this.h * 0.955, this.h * 0.995), t: 0, z: d.z })
        Object.assign(d, this.newDrop(false))
      }
    }
    for (const sp of this.splashes) sp.t += dt
    this.splashes = this.splashes.filter((sp) => sp.t < 0.35)
    for (const f of this.flakes) {
      f.y += f.speed * dt
      // ゆらゆら：粒ごとの揺れ幅（swayAmp px）と周期（swayFreq 回/秒）で左右に揺れ、風で少し流れる
      const w = Math.PI * 2 * f.swayFreq * 0.35
      f.x += (Math.cos(t * w + f.phase) * f.swayAmp * w + wind * 6 * (0.4 + f.z)) * dt
      if (f.y - f.r > this.h || f.x < -20 || f.x > this.w + 20)
        Object.assign(f, this.newFlake(false))
    }
    for (const c of this.clouds) {
      c.x += c.speed * dt
      if (c.x - c.scale * 2 > this.w) Object.assign(c, this.newCloud(-c.scale * 2))
    }
    for (const m of this.motes) {
      m.y -= m.speed * dt
      m.x += Math.sin(t * m.freq + m.phase) * 4 * dt
      if (m.y < -5) Object.assign(m, this.newMote(false))
    }
    if (this.scene.night && this.stars.length) {
      this.nextShooting -= dt
      if (this.nextShooting <= 0) {
        this.shooting = { x: rand(this.w * 0.2, this.w * 0.8), y: rand(0, this.h * 0.3), t: 0 }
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
    const inLayer = (z: number) => (layer === 'back' ? z < 0.5 : z >= 0.5)

    if (layer === 'back') {
      this.drawLight(ctx)
      this.drawStars(ctx)
    }
    for (const c of this.clouds)
      if (layer === 'back' || this.scene.kind === 'fog') this.drawCloud(ctx, c)

    // 雨：上が透けて下が濃い細い線
    const rain = night ? '205,218,236' : '86,104,126'
    ctx.lineCap = 'round'
    for (const d of this.drops) {
      if (!inLayer(d.z)) continue
      const slant = this.slant
      const x2 = d.x - d.len * slant
      const g = ctx.createLinearGradient(d.x, d.y - d.len, x2, d.y)
      g.addColorStop(0, `rgba(${rain},0)`)
      g.addColorStop(1, `rgba(${rain},${d.alpha})`)
      ctx.strokeStyle = g
      ctx.lineWidth = 0.4 + d.z * 0.7
      ctx.beginPath()
      ctx.moveTo(d.x + d.len * slant, d.y - d.len)
      ctx.lineTo(d.x, d.y)
      ctx.stroke()
    }
    if (layer === 'front')
      for (const s of this.splashes) {
        const p = s.t / 0.35
        ctx.strokeStyle = `rgba(${rain},${(1 - p) * 0.3})`
        ctx.lineWidth = 0.8
        ctx.beginPath()
        ctx.ellipse(s.x, s.y, 1.5 + p * 4 * s.z, 0.6 + p * 1.1, 0, Math.PI, 0)
        ctx.stroke()
      }

    // 雪：ふちのやわらかい丸。手前は大きく少しにじませる
    for (const f of this.flakes) {
      if (!inLayer(f.z)) continue
      const r = f.r * (f.z > 0.8 ? 1.6 : 1.25)
      const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, r)
      g.addColorStop(0, `rgba(255,255,255,${f.alpha})`)
      g.addColorStop(f.z > 0.8 ? 0.35 : 0.6, `rgba(255,255,255,${f.alpha * 0.85})`)
      g.addColorStop(1, 'rgba(255,255,255,0)')
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(f.x, f.y, r, 0, Math.PI * 2)
      ctx.fill()
    }

    if (layer === 'front') {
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

  private drawLight(ctx: CanvasRenderingContext2D) {
    const { kind, night } = this.scene
    if (night || (kind !== 'clear' && kind !== 'partly')) return
    // 右上からのやわらかい光。ゆっくり息をするように強さが変わる
    const breathe = 0.85 + 0.15 * Math.sin(this.time * 0.5)
    const cx = this.w * 0.82
    const cy = -this.h * 0.15
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, this.h * 1.2)
    g.addColorStop(0, `rgba(255,246,214,${0.55 * breathe})`)
    g.addColorStop(0.45, `rgba(255,246,214,${0.18 * breathe})`)
    g.addColorStop(1, 'rgba(255,246,214,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, this.w, this.h)
  }

  private drawStars(ctx: CanvasRenderingContext2D) {
    for (const s of this.stars) {
      const a = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(this.time * s.freq * 2 + s.phase))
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
    const alpha = (kind === 'fog' ? 0.32 : kind === 'partly' ? 0.3 : 0.1) * (0.6 + c.z * 0.4)
    for (const [dx, dy, s] of c.puffs) {
      const x = c.x + dx * c.scale
      const y = c.y + dy * c.scale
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
  }

  /** 粒の数（テスト用） */
  get counts() {
    return {
      drops: this.drops.length,
      flakes: this.flakes.length,
      clouds: this.clouds.length,
      stars: this.stars.length,
    }
  }
}
