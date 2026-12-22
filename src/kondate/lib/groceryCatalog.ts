import type { SectionId, ShoppingSectionId } from '@/kondate/api/schema'
import { normalizeFoodName } from '@/kondate/lib/foodCatalog'

/*
 * 買い物リスト・家にあるものの「品名の候補」。登録のシートで、打った文字に合うものを並べて選べるようにする。
 * 一覧にないものは、そのまま自由に入力できる。
 * 候補 = 家族がこれまでに使った名前（買い物リスト・家にあるもの）＋ よく買うもの（下の一覧）。
 */

const common: Array<[SectionId, string[]]> = [
  [
    'produce',
    [
      'キャベツ',
      '玉ねぎ',
      'にんじん',
      'じゃがいも',
      '大根',
      '白菜',
      'ほうれん草',
      '小松菜',
      'ブロッコリー',
      'トマト',
      'ミニトマト',
      'きゅうり',
      'なす',
      'ピーマン',
      'パプリカ',
      'もやし',
      'レタス',
      'ねぎ',
      '長ねぎ',
      '青ねぎ',
      'ごぼう',
      'れんこん',
      'かぼちゃ',
      'さつまいも',
      '里芋',
      'しょうが',
      'にんにく',
      'しめじ',
      'えのき',
      'しいたけ',
      'まいたけ',
      'エリンギ',
      'ズッキーニ',
      'アスパラガス',
      'オクラ',
      'ゴーヤ',
      '大葉',
      'みょうが',
      'パセリ',
      'バナナ',
      'りんご',
      'みかん',
      'いちご',
      'レモン',
      'キウイ',
      'ぶどう',
      'アボカド',
      '豆苗',
      '水菜',
      'セロリ',
      'とうもろこし',
    ],
  ],
  [
    'meat',
    [
      '鶏もも肉',
      '鶏むね肉',
      'ささみ',
      '手羽元',
      '手羽先',
      '豚こま肉',
      '豚バラ肉',
      '豚ロース',
      '豚ひき肉',
      '合いびき肉',
      '鶏ひき肉',
      '牛こま肉',
      '牛薄切り肉',
      'ベーコン',
      'ハム',
      'ウインナー',
    ],
  ],
  [
    'fish',
    [
      '鮭',
      '塩鮭',
      'さば',
      'あじ',
      'ぶり',
      'たら',
      'まぐろ',
      'さんま',
      'いか',
      'たこ',
      'しらす',
      'あさり',
      'ちくわ',
      'かまぼこ',
      'はんぺん',
      'むきえび',
    ],
  ],
  [
    'dairy',
    [
      '卵',
      '牛乳',
      '豆乳',
      'ヨーグルト',
      'チーズ',
      'スライスチーズ',
      'ピザ用チーズ',
      'バター',
      'マーガリン',
      '生クリーム',
      '豆腐',
      '絹豆腐',
      '木綿豆腐',
      '油揚げ',
      '厚揚げ',
      '納豆',
    ],
  ],
  [
    'bread',
    [
      '食パン',
      'ロールパン',
      'お米',
      'もち',
      'うどん',
      '冷凍うどん',
      'そうめん',
      'そば',
      'スパゲッティ',
      'マカロニ',
      '焼きそばの麺',
      'ラーメン',
      'シリアル',
      'ホットケーキミックス',
    ],
  ],
  [
    'seasoning',
    [
      'しょうゆ',
      'みそ',
      '塩',
      '砂糖',
      'こしょう',
      '酢',
      'みりん',
      '料理酒',
      'サラダ油',
      'ごま油',
      'オリーブオイル',
      'マヨネーズ',
      'ケチャップ',
      'ソース',
      'めんつゆ',
      'ポン酢',
      '顆粒だし',
      '鶏がらスープの素',
      'コンソメ',
      'カレールウ',
      'シチューのルウ',
      'わさび',
      'からし',
      'はちみつ',
    ],
  ],
  [
    'pantry',
    [
      '小麦粉',
      '片栗粉',
      'パン粉',
      'のり',
      'わかめ',
      'ひじき',
      '切り干し大根',
      'かつお節',
      'ごま',
      'トマト缶',
      'ツナ缶',
      'コーン缶',
      'さば缶',
      '春雨',
      'お茶',
      'コーヒー',
      'お菓子',
    ],
  ],
  [
    'frozen',
    [
      '冷凍ブロッコリー',
      '冷凍ほうれん草',
      '冷凍ミックスベジタブル',
      '冷凍餃子',
      'アイス',
      '冷凍コロッケ',
    ],
  ],
  [
    'household',
    [
      'ティッシュ',
      'トイレットペーパー',
      'キッチンペーパー',
      'ラップ',
      'アルミホイル',
      'ゴミ袋',
      '食器用洗剤',
      '洗濯洗剤',
      '柔軟剤',
      'シャンプー',
      'ボディソープ',
      '歯みがき粉',
      'スポンジ',
      '電池',
      'マスク',
      'おむつ',
      'おしりふき',
    ],
  ],
]

export type GrocerySuggestion = { name: string; section: ShoppingSectionId; used: boolean }

const catalog = common.flatMap(([section, names]) =>
  names.map((name) => ({ name, section, used: false })),
)

/**
 * 打った文字に合う候補。家族が使った名前を先に出す。
 * 何も打っていないときは、家族がよく使う名前を出す（なければ出さない）。
 */
export function suggestGroceries(
  query: string,
  used: Array<{ name: string; section: ShoppingSectionId }>,
  max = 8,
): GrocerySuggestion[] {
  const q = normalizeFoodName(query.trim())
  const seen = new Set<string>()
  const pool: GrocerySuggestion[] = []
  for (const u of used) {
    if (seen.has(u.name)) continue
    seen.add(u.name)
    pool.push({ name: u.name, section: u.section, used: true })
  }
  if (!q) return pool.slice(0, max)
  for (const c of catalog) {
    if (!seen.has(c.name)) pool.push(c)
  }
  const hits = pool.filter((s) => {
    const n = normalizeFoodName(s.name)
    // 打ったとおりの名前は出さない（「ニンジン」と打てば「にんじん」は出す）
    return n.includes(q) && s.name !== query.trim()
  })
  // 打った文字で始まるものを先に
  hits.sort((a, b) => {
    const sa = normalizeFoodName(a.name).startsWith(q) ? 0 : 1
    const sb = normalizeFoodName(b.name).startsWith(q) ? 0 : 1
    return sa - sb || Number(b.used) - Number(a.used)
  })
  return hits.slice(0, max)
}

const byName = new Map(catalog.map((c) => [normalizeFoodName(c.name), c.section]))

/** 一覧にある名前なら、その売り場 */
export function catalogSection(name: string): SectionId | null {
  const n = normalizeFoodName(name)
  return byName.get(n) ?? null
}
