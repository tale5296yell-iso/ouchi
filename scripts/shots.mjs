/*
 * 画面のスクリーンショット（段階U の見本との比べ用）。
 *
 *   pnpm build && node scripts/shots.mjs <出力先のフォルダー> [パス ...]
 *   パスの後ろに「#押すボタンの名前」を付けると、開いた後にそのボタンを押してから撮る（例：/schedule#予定を追加）
 *
 * - dist/ を手元で配り、API（/api/*）は下の見本のデータで差し替える（本番・仮公開の D1 には触らない）
 * - 家と車の画像は使わない（無地の画像に差し替える。自宅の絵を外に出さないため）
 * - 時刻は見本と同じ 12月19日（土）10:00 に固定する
 * - 幅 390px（見本と同じ）、deviceScaleFactor 2
 *
 * U2 の画面比較（home-u2.md の 12.4。scripts/shots-u2.mjs がまとめて呼ぶ）のための切り替え：
 *   SHOTS_TIME=13:10    時刻（日本時間。SHOTS_HOUR より優先）
 *   SHOTS_SCENE=next-car  14:10 の連続する予約（15:30 から パパ）を足す
 *   SHOTS_SCENE=prep-done 明日の持ち物を全部チェック済みにする
 *   SHOTS_SCENE=allergy   夕食にアレルギーの料理を入れる（主役が 1b の警告になる）
 *   SHOTS_SCENE=midnight  日付をまたぐ予約（今日 22:00–明日 0:00）にする。SHOTS_TIME=23:10 と使う
 *   SHOTS_WIDTH=320     画面の幅
 *   SHOTS_TEXT=1.3      文字の拡大（端末の文字の大きさを上げたときの代わり）
 *   SHOTS_REDUCED=1     動きを減らす設定
 *   SHOTS_DIST=<dir>    配るビルドのフォルダー（変更の前〈main〉のビルドを撮るとき）
 *   SHOTS_VIEWPORT=1    1画面ぶんだけ撮る（開いた瞬間に見える所）
 * 家と車の画像は、代わりの架空の家（scripts/shots/house.mjs）を使う
 */
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import path from 'node:path'

import { houseSvg } from './shots/house.mjs'

// Playwright は手元（クラウドのセッション）に入っている物を使う。プロジェクトの依存には足さない
const require = createRequire(import.meta.url)
const { chromium } = (() => {
  try {
    return require('playwright')
  } catch {
    return require(path.join(process.execPath, '../../lib/node_modules/playwright'))
  }
})()

const [outDir = 'shots', ...paths] = process.argv.slice(2)
const pages = paths.length > 0 ? paths : ['/', '/prep', '/life', '/schedule', '/todo']
const dist = path.resolve(process.env.SHOTS_DIST ?? 'dist')
if (!existsSync(dist)) throw new Error('先に pnpm build してください')
mkdirSync(outDir, { recursive: true })

const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
}
const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://x')
  let file = path.join(dist, decodeURIComponent(url.pathname))
  if (!file.startsWith(dist) || !existsSync(file) || statSync(file).isDirectory())
    file = path.join(dist, 'index.html')
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' })
  createReadStream(file).pipe(res)
}).listen(0)
const port = server.address().port

// 2026-12-19 10:00（日本時間）
const NOW = Date.UTC(2026, 11, 19, 1, 0)
const T = (h, m = 0, d = 0) =>
  Math.floor(NOW / 1000) - 3600 + h * 3600 + m * 60 + d * 86400 - 9 * 3600

const MEMBERS = [
  { id: 'm1', displayName: 'パパ', color: '#3a7bd5', shortLabel: 'パ', role: 'admin' },
  { id: 'm2', displayName: 'ママ', color: '#e0607e', shortLabel: 'マ', role: 'adult' },
  { id: 'm3', displayName: 'さら', color: '#e9a03b', shortLabel: 'さ', role: 'child' },
]
const DAY0 = Math.floor(NOW / 1000) - 10 * 3600 // 12/19 0:00 JST
const at = (h, m = 0, d = 0) => DAY0 + d * 86400 + h * 3600 + m * 60
void T

// 日用品の見本（5-1）
const SAMPLE_ITEMS = [
  {
    id: 'i1',
    name: 'トイレットペーパー',
    quantity: 1,
    unit: '袋',
    mode: 'count',
    level: null,
    reorderPoint: 1,
    location: '納戸',
    shopUrl: 'https://example.com/',
    version: 1,
    inList: true,
    low: true,
    needsCheck: false,
  },
  {
    id: 'i2',
    name: '食器用洗剤',
    quantity: 0,
    unit: '個',
    mode: 'level',
    level: 'low',
    reorderPoint: null,
    location: '台所の下',
    shopUrl: null,
    version: 1,
    inList: true,
    low: true,
    needsCheck: false,
  },
  {
    id: 'i3',
    name: 'ティッシュ',
    quantity: 4,
    unit: '箱',
    mode: 'count',
    level: null,
    reorderPoint: 1,
    location: 'リビング',
    shopUrl: null,
    version: 1,
    inList: false,
    low: false,
    needsCheck: false,
  },
  {
    id: 'i4',
    name: 'シャンプー',
    quantity: 0,
    unit: '個',
    mode: 'level',
    level: 'enough',
    reorderPoint: null,
    location: '浴室',
    shopUrl: null,
    version: 1,
    inList: false,
    low: false,
    needsCheck: false,
  },
  {
    id: 'i5',
    name: '単3電池',
    quantity: 6,
    unit: '本',
    mode: 'count',
    level: null,
    reorderPoint: 2,
    location: null,
    shopUrl: null,
    version: 1,
    inList: false,
    low: false,
    needsCheck: false,
  },
]

const API = {
  '/api/me': {
    user: { id: 'u1', loginId: 'papa', displayName: 'パパ' },
    isAdmin: true,
    member: { ...MEMBERS[0], family: { id: 'f1', name: 'いその家' } },
  },
  '/api/family': { members: MEMBERS, invitations: [] },
  '/api/events': {
    events: [
      {
        id: 'e1',
        mine: false,
        visibility: 'full',
        title: 'スイミング',
        location: null,
        memo: null,
        category: null,
        allDay: false,
        startAt: at(14),
        endAt: at(15),
        ownerMemberId: 'm2',
        memberIds: ['m3'],
      },
      {
        id: 'e2',
        mine: true,
        visibility: 'full',
        title: '公園でピクニック',
        location: null,
        memo: null,
        category: null,
        allDay: false,
        startAt: at(11, 0, 1),
        endAt: at(13, 0, 1),
        ownerMemberId: 'm1',
        memberIds: [],
        version: 1,
        car: null,
        rrule: null,
        occurrenceKey: null,
        carRule: null,
        carOff: false,
      },
      // 自分の予定（主役 5・予定のシート）。next-car の場面では、15:30 からの自分の車の予約が紐づく
      {
        id: 'e3',
        mine: true,
        visibility: 'full',
        title: '歯医者',
        location: '駅前のクリニック',
        memo: '診察券を持っていく',
        category: null,
        allDay: false,
        startAt: at(16),
        endAt: at(17),
        ownerMemberId: 'm1',
        memberIds: ['m1'],
        version: 1,
        car:
          process.env.SHOTS_SCENE === 'next-car'
            ? { id: 'c2', startAt: at(15, 30), endAt: at(17), version: 1 }
            : null,
        rrule: null,
        occurrenceKey: null,
        carRule: null,
        carOff: false,
      },
      // 家族の「時間帯のみ共有」の予定
      { id: 'e4', mine: false, visibility: 'busy', allDay: false, startAt: at(18), endAt: at(19) },
    ],
  },
  '/api/car': {
    reservations: [
      {
        id: 'c1',
        mine: false,
        label: '車の予約あり',
        reservedBy: 'm2',
        ...(process.env.SHOTS_SCENE === 'midnight'
          ? { startAt: at(22), endAt: at(24) }
          : { startAt: at(13, 30), endAt: at(15, 30) }),
      },
      ...(process.env.SHOTS_SCENE === 'next-car'
        ? [
            {
              id: 'c2',
              mine: true,
              label: '車の予約あり',
              reservedBy: 'm1',
              eventId: 'e3',
              version: 1,
              startAt: at(15, 30),
              endAt: at(17),
            },
          ]
        : []),
    ],
  },
  '/api/car/conflicts': { conflicts: [] },
  '/api/todos': {
    todos: [
      ['t1', '上履きを洗う', 'assigned', 'm1'],
      ['t2', '牛乳を買う', 'shared', null],
    ].map(([id, title, kind, who]) => ({
      id,
      mine: true,
      kind,
      ownerMemberId: 'm1',
      assigneeMemberId: who,
      title,
      memo: null,
      priority: 1,
      dueAt: at(23, 59),
      repeat: null,
      showOnCalendar: false,
      version: 1,
      items: [],
      done: null,
      occurrenceKey: 'once',
      eventId: null,
      eventTitle: null,
    })),
  },
  '/api/todos/summary': { open: 2, overdue: 0 },
  '/api/garbage': {
    rules: [
      { id: 'g1', name: '燃えるゴミ', weekdays: [1, 4], weeks: null },
      { id: 'g2', name: '資源ゴミ', weekdays: [0], weeks: null },
    ],
    exceptions: [],
    days: [{ date: '2026-12-20', names: ['資源ゴミ'] }],
    canEdit: true,
  },
  '/api/weather': {
    // SHOTS_WEATHER に天気の番号（WMO）を入れると、今の天気をそれにする（ホームの演出の確かめ用）
    current: { code: Number(process.env.SHOTS_WEATHER ?? 1), isDay: true },
    area: '13',
    areaName: '東京都',
    days: [
      { date: '2026-12-19', code: 1, max: 12, min: 4, pop: 10 },
      { date: '2026-12-20', code: 61, max: 12, min: 6, pop: 60 },
    ],
  },
  '/api/prep/items': {
    items: [
      { id: 'p1', memberId: 'm3', kind: 'item', title: '水筒', checked: true },
      {
        id: 'p2',
        memberId: 'm3',
        kind: 'lunch',
        title: 'お弁当',
        checked: process.env.SHOTS_SCENE === 'prep-done',
      },
      {
        id: 'p3',
        memberId: null,
        kind: 'item',
        title: '折りたたみ傘',
        checked: process.env.SHOTS_SCENE === 'prep-done',
      },
    ],
  },
  '/api/prep/wake': {
    settings: { travelMin: 20, prepMin: 40, bufferMin: 10 },
    candidates: [],
    chosen: null,
    stale: false,
    wakeAt: at(7, 30, 1),
  },
  '/api/notify/settings': {
    settings: [
      { kind: 'event', enabled: true, time: null },
      { kind: 'garbage_evening', enabled: true, time: '20:00' },
      { kind: 'garbage_morning', enabled: true, time: '07:00' },
      { kind: 'prep_evening', enabled: true, time: '21:00' },
    ],
    devices: 1,
  },
  '/api/push/devices': { devices: [] },
  '/api/kondate/status': { enabled: true, ngConfirmed: true },
  '/api/kondate/household': {
    members: [
      { id: 'm1', name: 'パパ', kind: 'adult', age: null, color: 'blue' },
      { id: 'm2', name: 'ママ', kind: 'adult', age: null, color: 'pink' },
      { id: 'm3', name: 'さら', kind: 'child', age: 7, color: 'orange' },
    ],
    ngFoods: [],
    noNgFoodsConfirmed: true,
    budget: 'normal',
    onboarded: true,
    version: 1,
  },
  '/api/kondate/home': {
    date: '2026-12-19',
    weekPlannedCount: 5,
    meals: [
      { slot: 'lunch', dishes: [] },
      {
        slot: 'dinner',
        dishes: [
          {
            position: 0,
            entry: {
              date: '2026-12-19',
              slot: 'dinner',
              position: 0,
              recipeId: 'r1',
              freeText: null,
            },
            recipe: {
              id: 'r1',
              name: 'チキンカレー',
              emoji: '🍛',
              minutes: 40,
              servings: 4,
              tags: [],
              rating: 'good',
              ingredients: [],
            },
            ngMatches:
              process.env.SHOTS_SCENE === 'allergy'
                ? [{ ngFoodId: 'n1', ngName: 'えび', severity: 'allergy', ingredientName: 'えび' }]
                : [],
          },
          {
            position: 1,
            entry: {
              date: '2026-12-19',
              slot: 'dinner',
              position: 1,
              recipeId: null,
              freeText: 'サラダ',
            },
            recipe: null,
            ngMatches: [],
          },
        ],
      },
    ],
    shopping: { total: 4, checked: 1 },
  },
  '/api/kondate/recipes': [],
  '/api/kondate/items': { items: SAMPLE_ITEMS },
  '/api/kondate/items/i1': {
    item: SAMPLE_ITEMS[0],
    barcodes: ['4901234567894'],
    purchases: [
      {
        id: 'p2',
        quantity: 1,
        mode: 'count',
        purchasedAt: NOW / 1000 - 86400 * 9,
        purchasedBy: 'ママ',
        undoneAt: null,
      },
      {
        id: 'p1',
        quantity: 1,
        mode: 'count',
        purchasedAt: NOW / 1000 - 86400 * 30,
        purchasedBy: 'パパ',
        undoneAt: null,
      },
    ],
  },
  '/api/attachments': { attachments: [], canEdit: true },
}

// ホーム専用の2日分。スイミングと、連続する予約の場面の歯医者だけに車を付ける。
// 時間帯のみの予定や深夜の単独予約は組にしない。比較用に従来の一覧はそのまま残す。
const homeEvents = [...API['/api/events'].events].sort((a, b) => a.startAt - b.startAt)
const homeCars = API['/api/car'].reservations
const { user, member } = API['/api/me']
API['/api/home/schedule'] = {
  viewer: { userId: user.id, memberId: member.id, familyId: member.family.id },
  date: '2026-12-19',
  events: homeEvents.map(({ id, rrule, version, car, occurrenceKey, carRule, carOff, ...event }) =>
    event.mine ? { ...event, id, recurring: Boolean(rrule) } : event,
  ),
  cars: homeCars.map(({ eventId, version, ...car }) => car),
  pairs: homeCars.flatMap((car, carIndex) => {
    const eventId = car.id === 'c1' && process.env.SHOTS_SCENE !== 'midnight' ? 'e1' : car.eventId
    const eventIndex = homeEvents.findIndex((e) => e.id === eventId && e.visibility === 'full')
    return eventIndex < 0 ? [] : [{ eventIndex, carIndex }]
  }),
}

// 家と車の画像の代わり（透明な 1px の PNG。背景と天気の演出が見えるように）
const BLANK = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGBgAAAABQABpfZFQAAAAABJRU5ErkJggg==',
  'base64',
)

const browser = await chromium.launch()
const context = await browser.newContext({
  viewport: { width: Number(process.env.SHOTS_WIDTH ?? 390), height: 844 },
  reducedMotion: process.env.SHOTS_REDUCED ? 'reduce' : 'no-preference',
  deviceScaleFactor: 2,
  locale: 'ja-JP',
  timezoneId: 'Asia/Tokyo',
  serviceWorkers: 'block',
  // SHOTS_VIDEO があれば、動きを動画（webm）でも残す
  ...(process.env.SHOTS_VIDEO
    ? { recordVideo: { dir: outDir, size: { width: 390, height: 844 } } }
    : {}),
})
await context.route('**/api/**', (route) => {
  const url = new URL(route.request().url())
  // 飾りの絵（自宅の絵ではない）は、SHOTS_ART のフォルダーに切り出した物があれば使う
  const art = /^\/api\/assets\/art\/([\w-]+)\.png$/.exec(url.pathname)
  if (art && process.env.SHOTS_ART && existsSync(path.join(process.env.SHOTS_ART, `${art[1]}.png`)))
    return route.fulfill({
      status: 200,
      contentType: 'image/png',
      path: path.join(process.env.SHOTS_ART, `${art[1]}.png`),
    })
  // 家と車の絵は、代わりの架空の家
  if (url.pathname === '/api/assets/home-image')
    return route.fulfill({
      status: 200,
      contentType: 'image/svg+xml',
      body: houseSvg(url.searchParams.get('state') === 'away' ? 'away' : 'home'),
    })
  if (url.pathname.startsWith('/api/assets/'))
    return route.fulfill({ status: 200, contentType: 'image/png', body: BLANK })
  let body = API[url.pathname]
  // 予定と車は、頼まれた期間に重なる物だけ（本物の API と同じ）
  const from = Number(url.searchParams.get('from'))
  const to = Number(url.searchParams.get('to'))
  if (body && from && to && (url.pathname === '/api/events' || url.pathname === '/api/car')) {
    const key = url.pathname === '/api/events' ? 'events' : 'reservations'
    const inRange = (x) => x.startAt < to && x.endAt > from
    body = { [key]: body[key].filter(inRange) }
    if (key === 'events' && url.searchParams.get('calendar') === '1') {
      const home = API['/api/home/schedule']
      body.viewer = home.viewer
      body.reservations = homeCars.filter(inRange)
      body.pairs = home.pairs.flatMap((pair) => {
        const eventIndex = body.events.indexOf(homeEvents[pair.eventIndex])
        const carIndex = body.reservations.indexOf(homeCars[pair.carIndex])
        return eventIndex >= 0 && carIndex >= 0 ? [{ eventIndex, carIndex }] : []
      })
    }
  }
  return body
    ? route.fulfill({ status: 200, json: body })
    : route.fulfill({ status: 404, json: { error: { code: 'not_found', message: '見本なし' } } })
})
const page = await context.newPage()
// 文字の拡大（端末の文字の大きさを上げたときの代わり）。アプリの文字の設定より強く当てる
if (process.env.SHOTS_TEXT) {
  const scale = Number(process.env.SHOTS_TEXT)
  await page.addInitScript((k) => {
    document.addEventListener('DOMContentLoaded', () => {
      const st = document.createElement('style')
      st.textContent = `html{font-size:${16 * k}px !important}`
      document.head.append(st)
    })
  }, scale)
}
// SHOTS_HOUR で時刻（日本時間の時）を変えられる。演出が動くよう、時計は止めずに始まりの時刻だけ決める
const [hh, mm] = (process.env.SHOTS_TIME ?? '').split(':').map(Number)
const startAt = process.env.SHOTS_TIME
  ? Date.UTC(2026, 11, 19, (hh ?? 10) - 9, mm ?? 0)
  : process.env.SHOTS_HOUR
    ? Date.UTC(2026, 11, 19, Number(process.env.SHOTS_HOUR) - 9, 0)
    : NOW
await page.clock.install({ time: new Date(startAt) })
for (const spec of pages) {
  const [p, ...clicks] = spec.split('#')
  await page.goto(`http://localhost:${port}${p}`)
  await page.waitForLoadState('networkidle')
  for (const name of clicks) {
    await page.getByRole('button', { name }).first().click()
    await page.waitForLoadState('networkidle')
  }
  await page.waitForTimeout(Number(process.env.SHOTS_WAIT ?? 300))
  const name =
    (p === '/' ? 'home' : p.replace(/\W+/g, '-').replace(/^-|-$/g, '')) +
    clicks.map((_, i) => `-click${i + 1}`).join('')
  // SHOTS_VIEWPORT があれば、1画面ぶん（開いた瞬間に見える所）だけを撮る
  await page.screenshot({
    path: path.join(outDir, `${name}.png`),
    fullPage: !process.env.SHOTS_VIEWPORT,
  })
  console.log(`撮った：${name}.png`)
}
await browser.close()
server.close()
