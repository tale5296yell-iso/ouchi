// アプリのアイコンの PNG を作る: node scripts/make-icons.cjs scripts/icon-source.svg public
const { chromium } = require('playwright')
const fs = require('node:fs')
const svg = fs.readFileSync(process.argv[2], 'utf8')
;(async () => {
  const b = await chromium.launch()
  const p = await b.newPage()
  // [ファイル名, 大きさ, 絵の縮小率（maskable は安全な範囲に収める）, 角丸]
  const jobs = [
    ['pwa-192x192.png', 192, 1, 0.22],
    ['pwa-512x512.png', 512, 1, 0.22],
    ['maskable-icon-512x512.png', 512, 0.8, 0],
    ['apple-touch-icon-180x180.png', 180, 1, 0],
  ]
  for (const [name, size, scale, r] of jobs) {
    await p.setViewportSize({ width: size, height: size })
    const inner = svg.replace('<svg ', `<svg width="${size * scale}" height="${size * scale}" `)
    await p.setContent(
      `<html><body style="margin:0;background:transparent"><div style="width:${size}px;height:${size}px;display:grid;place-items:center;background:#1D3932;border-radius:${r * size}px;overflow:hidden">${inner}</div></body></html>`,
    )
    await p.screenshot({ path: `${process.argv[3]}/${name}`, omitBackground: true })
  }
  await b.close()
})()
