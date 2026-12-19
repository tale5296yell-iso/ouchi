/** 雨だけは背景に描き込まず、雲の手前から路面まで同じ風を受けて落ちる。 */
type Drop = { x: number; y: number; speed: number; ground: number }
type Ripple = { x: number; y: number; age: number; radius: number }

// 距離ごとにまとめて線を引き、毎フレーム粒の数だけグラデーションを作るのを避ける。
const depths = [
  { speed: 195, width: 0.48, opacity: 0.25, share: 0.48 },
  { speed: 330, width: 0.62, opacity: 0.33, share: 0.32 },
  { speed: 485, width: 0.8, opacity: 0.4, share: 0.16 },
  { speed: 700, width: 1.05, opacity: 0.44, share: 0.04 },
]

export class Rain {
  private width = 0
  private height = 0
  private layers: Drop[][] = []
  private ripples: Ripple[] = []
  private slope = -0.23

  get count() {
    return this.layers.reduce((n, layer) => n + layer.length, 0)
  }

  resize(width: number, height: number, intensity: number) {
    if (this.width === width && this.height === height) return
    this.width = width
    this.height = height
    this.ripples = []
    const count = Math.min(620, (width * height * intensity) / 245)
    this.layers = depths.map(({ speed, share }) =>
      Array.from({ length: Math.round(count * share) }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        speed: speed * (0.78 + Math.random() * 0.44),
        ground: height - Math.random() * width * 0.043,
      })),
    )
  }

  step(dt: number, time: number) {
    this.slope = -0.23 + 0.055 * Math.sin(time * 1.18) + 0.027 * Math.sin(time * 2.6)
    for (const r of this.ripples) r.age += dt
    this.ripples = this.ripples.filter((r) => r.age < 0.42)
    for (const [i, drops] of this.layers.entries()) {
      for (const d of drops) {
        const dy = dt * d.speed
        d.x += dy * this.slope
        d.y += dy
        // 右端からも風に乗せて、上から下まで均等に降らせる。
        if (d.x < -10) d.x += this.width + 10
        if (d.y < d.ground) continue
        const overshoot = d.y - d.ground
        if (i >= 2 && Math.random() < 0.26 && this.ripples.length < 24) {
          this.ripples.push({
            x: d.x - overshoot * this.slope,
            y: d.ground,
            age: overshoot / d.speed,
            radius: 3 + Math.random() * 5,
          })
        }
        d.y = -Math.random() * 18
        d.x = Math.random() * this.width
        d.ground = this.height - Math.random() * this.width * 0.043
      }
    }
  }

  draw(ctx: CanvasRenderingContext2D, night: boolean) {
    ctx.save()
    ctx.lineCap = 'round'
    ctx.strokeStyle = night ? '#cce6ff' : '#f7fcff'
    for (const [i, drops] of this.layers.entries()) {
      const { width, opacity } = depths[i]
      ctx.lineWidth = width
      // 尾は直前に通った位置へ伸ばす。細い尾と明るい先端で残像を表す。
      for (const tail of [true, false]) {
        ctx.globalAlpha = opacity * (tail ? 0.44 : 1)
        ctx.beginPath()
        for (const d of drops) {
          const length = d.speed * 0.037
          const a = tail ? length : length * 0.44
          const b = tail ? length * 0.44 : 0
          ctx.moveTo(d.x - a * this.slope, d.y - a)
          ctx.lineTo(d.x - b * this.slope, d.y - b)
        }
        ctx.stroke()
      }
    }
    for (const r of this.ripples) {
      const t = r.age / 0.42
      const size = r.radius * Math.sqrt(t)
      ctx.globalAlpha = (1 - t) * 0.62
      ctx.lineWidth = 0.65
      ctx.beginPath()
      ctx.ellipse(r.x, r.y, size, size * 0.24, 0, 0, Math.PI * 2)
      ctx.stroke()
      if (t < 0.36) {
        const h = 1.8 * Math.sin((t / 0.36) * Math.PI)
        ctx.beginPath()
        ctx.moveTo(r.x - size * 0.5, r.y - h)
        ctx.lineTo(r.x, r.y)
        ctx.lineTo(r.x + size * 0.6, r.y - h * 1.5)
        ctx.stroke()
      }
    }
    ctx.restore()
  }
}
