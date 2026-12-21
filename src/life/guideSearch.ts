// 使い方ガイドの検索。従来の検索（NFKC・大小文字・かな表記の吸収・複数語の AND・部分一致・空なら全件）に、
// 素朴な言い換え（「クルマ」で「車」など）を双方向に足したもの。

export function normalizeGuideText(s: string): string {
  return s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 96))
}

// 同じ意味の言葉の組。どれで探しても、組のどれかが載っている文に当たる（正規化の前の書き方でよい）。
const SYNONYM_GROUPS: string[][] = [
  ['車', 'くるま', 'クルマ'],
  ['買い物', '買物', 'かいもの', 'ショッピング'],
  ['ごみ', 'ゴミ', '塵', 'ごみ出し', 'ゴミ出し'],
  ['献立', 'こんだて', 'メニュー'],
  ['やること', 'todo', 'to-do', 'to do', 'タスク', 'やることリスト'],
  ['スマートフォン', 'スマホ', '携帯', '携帯電話'],
  ['持ち物', '持ちもの', 'もちもの', '持物'],
  ['予定', 'よてい', 'スケジュール'],
  ['カレンダー', 'かれんだー'],
  ['家族', 'かぞく'],
  ['通知', 'つうち', 'お知らせ'],
  ['写真', 'しゃしん'],
  ['設定', 'せってい'],
  ['予約', 'よやく'],
  ['天気', 'てんき', '天候'],
  ['アイコン', 'あいこん'],
]

const GROUPS: string[][] = SYNONYM_GROUPS.map((g) => [...new Set(g.map(normalizeGuideText))])

// 検索語 1 つの言い換え候補（自分自身を含む）。語の中に組の言葉が含まれていれば、その部分を入れ替える。
function variants(word: string): string[] {
  const out = new Set([word])
  for (const group of GROUPS) {
    for (const term of group) {
      if (!word.includes(term)) continue
      for (const alt of group) {
        if (alt !== term) out.add(word.replace(term, alt))
      }
    }
  }
  return [...out]
}

export function matchesGuide(query: string, text: string): boolean {
  const words = normalizeGuideText(query).trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return true
  const body = normalizeGuideText(text)
  return words.every((w) => variants(w).some((v) => body.includes(v)))
}
