// D1 の並行の書き込みの試験（PR 2-4、architecture.md の 3.4 の「同時の書き込み」）。
// 車の予約の「1文の条件付きの書き込み」を実環境の D1 に並行で送り、二重予約が起きないかを確かめる。
//
// 使い方（使い捨ての D1 を作ってから。本番の ouchi には当てない）：
//   NODE_USE_ENV_PROXY=1 node scripts/d1-race-test.mjs <アカウント ID> <使い捨ての D1 の ID>
// Cloudflare の API の認証は、環境（プロキシ）か CLOUDFLARE_API_TOKEN で渡す。
// 合格：各回 1件だけ通り（inserted = expectedInserted）、移動は各回 1件だけ、重なりは 0組。
const [acc, db] = process.argv.slice(2)
if (!acc || !db) throw new Error('アカウント ID と D1 の ID を渡してください')
const base = `https://api.cloudflare.com/client/v4/accounts/${acc}/d1/database/${db}`
const headers = { 'content-type': 'application/json' }
if (process.env.CLOUDFLARE_API_TOKEN)
  headers.authorization = `Bearer ${process.env.CLOUDFLARE_API_TOKEN}`
const info = await (await fetch(base, { headers })).json()
if (!info.success || info.result.name === 'ouchi')
  throw new Error('使い捨ての D1 を指定してください（本番の ouchi には当てない）')
const url = `${base}/query`
async function q(sql, params = []) {
  const r = await fetch(url, { method: 'POST', headers, body: JSON.stringify({ sql, params }) })
  const j = await r.json()
  if (!j.success) throw new Error(JSON.stringify(j.errors))
  return j.result[0]
}
await q(
  `CREATE TABLE IF NOT EXISTS car (id TEXT PRIMARY KEY, fam TEXT, s INTEGER, e INTEGER, status TEXT, version INTEGER DEFAULT 1, CHECK (s < e))`,
)
await q(`DELETE FROM car`)
const INSERT = `INSERT INTO car (id, fam, s, e, status) SELECT ?1, 'f', ?2, ?3, 'active'
  WHERE NOT EXISTS (SELECT 1 FROM car WHERE fam = 'f' AND status = 'active' AND s < ?3 AND ?2 < e)`
const MOVE = `UPDATE car SET s = ?2, e = ?3, version = version + 1 WHERE id = ?1 AND status = 'active'
  AND NOT EXISTS (SELECT 1 FROM car o WHERE o.fam = 'f' AND o.status = 'active' AND o.id != ?1 AND o.s < ?3 AND ?2 < o.e)`
let inserted = 0,
  attempts = 0
const ROUNDS = 10,
  PAR = 20
for (let r = 0; r < ROUNDS; r++) {
  const base = r * 100000
  // 同じ時間帯に重なる20件を同時に送る（始まりを少しずつずらす）
  const res = await Promise.all(
    Array.from({ length: PAR }, (_, i) =>
      q(INSERT, [`r${r}-${i}`, base + i * 60, base + 3600 + i * 60]).then((x) => x.meta.changes),
    ),
  )
  attempts += PAR
  inserted += res.reduce((a, b) => a + b, 0)
}
// 予約を動かす：離れた2件を、同じ空き枠へ同時に動かす（片方だけが通るはず）
await q(INSERT, ['m1', 9e6, 9e6 + 3600])
await q(INSERT, ['m2', 9.5e6, 9.5e6 + 3600])
const moveWins = []
for (let k = 0; k < 10; k++) {
  const t = 1e7 + k * 100000
  const r = await Promise.all(
    ['m1', 'm2'].map((id) => q(MOVE, [id, t, t + 3600]).then((x) => x.meta.changes)),
  )
  moveWins.push(r[0] + r[1])
}
const overlaps = await q(
  `SELECT count(*) AS n FROM car a JOIN car b ON a.id < b.id AND a.status='active' AND b.status='active' AND a.s < b.e AND b.s < a.e`,
)
console.log(
  JSON.stringify({
    attempts,
    inserted,
    expectedInserted: ROUNDS,
    moveWinsPerRound: moveWins,
    overlappingPairs: overlaps.results[0].n,
  }),
)
