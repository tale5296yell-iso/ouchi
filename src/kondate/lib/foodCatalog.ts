/*
 * 「食べられないもの」の辞書。登録の画面（分類つきの一覧）と、NG 照合（src/lib/allergen.ts）の両方で使う。
 * - name: 一覧に出す名前（登録される名前）
 * - aliases: 同じ食材の別の書き方（材料の名前にこれが含まれていても当てる）
 * - members: まとめた言葉（「きのこ類」など）の中身。中身の食材の書き方すべてで当てる
 * - excludes: 当てたくない言い回し（例: 果物の「もも」に、鶏の「もも肉」を当てない）
 * 安全側に倒すので、迷うものは広めに当てる。
 */

export type FoodEntry = {
  name: string
  aliases?: string[]
  members?: string[]
  excludes?: string[]
}

export type FoodCategory = { id: string; label: string; hint?: string; items: FoodEntry[] }

export const foodCategories: FoodCategory[] = [
  {
    id: 'allergen-required',
    label: '表示義務の8品目',
    hint: '食品表示で必ず書かれる主なアレルギー',
    items: [
      { name: 'えび', aliases: ['海老', '蝦', 'シュリンプ', '桜えび', '干しえび'] },
      { name: 'かに', aliases: ['蟹', 'カニカマ', 'かにかま'] },
      { name: 'くるみ', aliases: ['胡桃', 'ウォールナッツ'] },
      {
        name: '小麦',
        aliases: ['こむぎ', '小麦粉', '薄力粉', '強力粉', '中力粉', 'パン粉', '全粒粉'],
      },
      { name: 'そば', aliases: ['蕎麦', 'そば粉'], excludes: ['焼きそば', 'やきそば', '中華そば'] },
      { name: '卵', aliases: ['たまご', '玉子', '鶏卵', '卵黄', '卵白', 'マヨネーズ'] },
      {
        name: '乳',
        aliases: ['牛乳', 'ミルク', 'チーズ', 'バター', '生クリーム', 'ヨーグルト', '練乳'],
        excludes: ['豆乳', '乳酸菌'],
      },
      { name: '落花生', aliases: ['らっかせい', 'ピーナッツ', 'ピーナツ'] },
    ],
  },
  {
    id: 'allergen-recommended',
    label: '表示推奨の20品目',
    hint: '食品表示で書くことがすすめられているもの',
    items: [
      { name: 'アーモンド' },
      { name: 'あわび', aliases: ['鮑'] },
      { name: 'いか', aliases: ['烏賊', 'するめ'] },
      { name: 'いくら', aliases: ['筋子', 'すじこ'] },
      { name: 'オレンジ' },
      { name: 'カシューナッツ' },
      { name: 'キウイフルーツ', aliases: ['キウイ'] },
      { name: '牛肉', aliases: ['ぎゅうにく', '牛こま', '牛ひき', '牛バラ', '牛もも'] },
      { name: 'ごま', aliases: ['胡麻', 'ごま油', 'ねりごま'] },
      { name: 'さけ', aliases: ['鮭', 'サーモン', 'しゃけ'] },
      { name: 'さば', aliases: ['鯖'] },
      { name: '大豆', aliases: ['だいず', '豆腐', '納豆', '豆乳', '油揚げ', '厚揚げ', 'きな粉'] },
      {
        name: '鶏肉',
        aliases: ['とりにく', '鶏もも', '鶏むね', 'ささみ', '手羽', '鶏ひき', 'とりもも'],
      },
      { name: 'バナナ' },
      { name: '豚肉', aliases: ['ぶたにく', '豚こま', '豚バラ', '豚ひき', 'ベーコン', 'ハム'] },
      { name: 'マカダミアナッツ' },
      {
        name: 'もも',
        aliases: ['桃', 'ピーチ'],
        excludes: ['鶏もも', 'とりもも', 'もも肉', '牛もも'],
      },
      { name: 'やまいも', aliases: ['山芋', '長芋', 'ながいも', 'とろろ', '自然薯'] },
      { name: 'りんご', aliases: ['林檎', 'アップル'] },
      { name: 'ゼラチン' },
    ],
  },
  {
    id: 'groups',
    label: 'まとめて',
    hint: '選ぶと、中身の食材すべてに当たります',
    items: [
      { name: '甲殻類', members: ['えび', 'かに'] },
      {
        name: '魚介類',
        aliases: ['海鮮', '魚介'],
        members: [
          'さけ',
          'さば',
          'あじ',
          'いわし',
          'さんま',
          'まぐろ',
          'かつお',
          'たら',
          'ぶり',
          'たい',
          'しらす',
          'えび',
          'かに',
          'いか',
          'たこ',
          '貝類',
          '魚卵',
        ],
      },
      { name: '青魚', members: ['さば', 'あじ', 'いわし', 'さんま', 'ぶり'] },
      {
        name: '貝類',
        aliases: ['貝'],
        members: ['あさり', 'しじみ', 'はまぐり', 'かき', 'ほたて', 'あわび'],
      },
      { name: '魚卵', members: ['いくら', 'たらこ', '明太子', '数の子'] },
      {
        name: 'きのこ類',
        aliases: ['きのこ', 'キノコ', '茸'],
        members: [
          'しいたけ',
          'しめじ',
          'えのき',
          'まいたけ',
          'エリンギ',
          'マッシュルーム',
          'なめこ',
        ],
      },
      {
        name: 'ナッツ類',
        aliases: ['ナッツ'],
        members: [
          'くるみ',
          'アーモンド',
          'カシューナッツ',
          'マカダミアナッツ',
          'ピスタチオ',
          'ヘーゼルナッツ',
        ],
      },
      { name: '乳製品', members: ['乳'] },
      {
        name: '肉類',
        aliases: ['お肉'],
        members: ['牛肉', '豚肉', '鶏肉', 'ラム肉', 'ひき肉', 'レバー'],
      },
      { name: '豆類', members: ['大豆', 'あずき', 'いんげん豆', 'ひよこ豆', 'えんどう豆'] },
    ],
  },
  {
    id: 'seafood',
    label: '魚・魚介',
    items: [
      { name: 'あじ', aliases: ['鯵'] },
      { name: 'いわし', aliases: ['鰯'] },
      { name: 'さんま', aliases: ['秋刀魚'] },
      { name: 'まぐろ', aliases: ['鮪', 'ツナ'] },
      { name: 'かつお', aliases: ['鰹', 'かつお節', 'かつおぶし'] },
      { name: 'たら', aliases: ['鱈'] },
      { name: 'ぶり', aliases: ['鰤'] },
      { name: 'たい', aliases: ['鯛'] },
      { name: 'うなぎ', aliases: ['鰻'] },
      { name: 'しらす' },
      { name: 'たこ', aliases: ['蛸', '章魚'] },
      { name: 'あさり', aliases: ['浅蜊'] },
      { name: 'しじみ', aliases: ['蜆'] },
      { name: 'はまぐり', aliases: ['蛤'] },
      { name: 'かき（貝）', aliases: ['牡蠣', 'カキフライ'] },
      { name: 'ほたて', aliases: ['帆立', 'ホタテ'] },
      { name: 'うに', aliases: ['雲丹'] },
      { name: 'たらこ', aliases: ['鱈子'] },
      { name: '明太子', aliases: ['めんたいこ'] },
      { name: '数の子', aliases: ['かずのこ'] },
      { name: 'のり', aliases: ['海苔'] },
      { name: 'わかめ', aliases: ['若布'] },
    ],
  },
  {
    id: 'meat',
    label: '肉',
    items: [
      { name: 'ラム肉', aliases: ['ラム', 'マトン', '羊肉'] },
      { name: 'ひき肉', aliases: ['挽き肉', 'ひきにく', 'ミンチ'] },
      { name: 'レバー', aliases: ['肝'] },
      { name: 'ソーセージ', aliases: ['ウインナー'] },
    ],
  },
  {
    id: 'egg-dairy-soy',
    label: '卵・乳・大豆',
    items: [
      { name: 'チーズ' },
      { name: 'ヨーグルト' },
      { name: '生クリーム' },
      { name: '豆腐', aliases: ['とうふ'] },
      { name: '納豆', aliases: ['なっとう'] },
      { name: '豆乳' },
    ],
  },
  {
    id: 'grain',
    label: '穀物・麺',
    items: [
      { name: 'うどん' },
      { name: 'パスタ', aliases: ['スパゲッティ', 'スパゲティ', 'マカロニ'] },
      { name: '中華麺', aliases: ['ラーメン', '焼きそば', 'やきそば'] },
      { name: 'パン', aliases: ['食パン', 'ロールパン'], excludes: ['パン粉'] },
      { name: '米', aliases: ['ごはん', 'ご飯', '白米'] },
      { name: 'もち', aliases: ['餅'] },
    ],
  },
  {
    id: 'vegetable',
    label: '野菜',
    items: [
      { name: 'にんじん', aliases: ['人参'] },
      { name: 'ピーマン' },
      { name: 'パプリカ' },
      { name: 'なす', aliases: ['茄子', 'なすび'] },
      { name: 'トマト', aliases: ['ミニトマト', 'トマト缶'] },
      { name: 'セロリ' },
      { name: 'パクチー', aliases: ['香菜', 'コリアンダー'] },
      { name: '玉ねぎ', aliases: ['たまねぎ', '玉葱', 'オニオン'] },
      { name: 'ねぎ', aliases: ['長ねぎ', '長葱', '青ねぎ', '万能ねぎ', '葱'] },
      { name: 'しょうが', aliases: ['生姜', 'ジンジャー'] },
      { name: 'にんにく', aliases: ['大蒜', 'ガーリック'] },
      { name: 'ゴーヤ', aliases: ['にがうり'] },
      { name: 'ほうれん草', aliases: ['ほうれんそう'] },
      { name: 'ブロッコリー' },
      { name: 'かぼちゃ', aliases: ['南瓜'] },
      { name: 'きゅうり', aliases: ['胡瓜'] },
      { name: 'グリーンピース', aliases: ['えんどう豆'] },
      { name: 'オクラ' },
      { name: 'みょうが', aliases: ['茗荷'] },
      { name: 'しそ', aliases: ['大葉', '紫蘇'] },
      { name: 'さといも', aliases: ['里芋'] },
      { name: 'じゃがいも', aliases: ['馬鈴薯', 'ポテト'] },
      { name: 'セロリ・香味野菜', members: ['セロリ', 'パクチー', 'みょうが', 'しそ'] },
    ],
  },
  {
    id: 'mushroom',
    label: 'きのこ',
    items: [
      { name: 'しいたけ', aliases: ['椎茸'] },
      { name: 'しめじ' },
      { name: 'えのき', aliases: ['えのきだけ'] },
      { name: 'まいたけ', aliases: ['舞茸'] },
      { name: 'エリンギ' },
      { name: 'マッシュルーム' },
      { name: 'なめこ' },
    ],
  },
  {
    id: 'fruit',
    label: '果物',
    items: [
      { name: 'いちご', aliases: ['苺'] },
      { name: 'メロン' },
      { name: 'すいか', aliases: ['西瓜'] },
      { name: 'パイナップル', aliases: ['パイン'] },
      { name: 'マンゴー' },
      { name: 'ぶどう', aliases: ['葡萄', 'レーズン'] },
      { name: 'さくらんぼ', aliases: ['チェリー'] },
      { name: 'グレープフルーツ' },
      { name: 'アボカド' },
    ],
  },
  {
    id: 'nut-seed',
    label: 'ナッツ・種',
    items: [{ name: 'ピスタチオ' }, { name: 'ヘーゼルナッツ' }, { name: 'ココナッツ' }],
  },
  {
    id: 'other',
    label: '豆・調味料など',
    items: [
      { name: 'あずき', aliases: ['小豆', 'あんこ'] },
      { name: 'いんげん豆' },
      { name: 'ひよこ豆' },
      { name: 'わさび', aliases: ['山葵'] },
      { name: 'からし', aliases: ['辛子', 'マスタード'] },
      { name: '唐辛子', aliases: ['とうがらし', '一味', '七味', '豆板醤', 'ラー油'] },
      { name: 'こんにゃく', aliases: ['蒟蒻', 'しらたき'] },
      { name: 'カレー粉' },
    ],
  },
]

/** カタカナ→ひらがな・全角半角・空白をそろえる（照合用） */
export function normalizeFoodName(s: string): string {
  return s
    .normalize('NFKC')
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/\s+/g, '')
    .toLowerCase()
}

const entries = foodCategories.flatMap((c) => c.items)
// 項目の名前を先に引けるようにする（「豆腐」は「大豆」の別の書き方でもあるが、項目の「豆腐」を優先する）
const byKey = new Map<string, FoodEntry>()
for (const e of entries) {
  const k = normalizeFoodName(e.name)
  if (!byKey.has(k)) byKey.set(k, e)
}
for (const e of entries) {
  for (const n of e.aliases ?? []) {
    const k = normalizeFoodName(n)
    if (!byKey.has(k)) byKey.set(k, e)
  }
}

/** 名前（または別の書き方）から辞書の項目を探す */
export function findFoodEntry(name: string): FoodEntry | undefined {
  return byKey.get(normalizeFoodName(name))
}

export type MatchRule = { terms: string[]; excludes: string[] }

/** その名前で登録したときに、材料の名前と照合する言葉（まとめた言葉は中身をたどる） */
export function matchRule(name: string): MatchRule {
  const key = normalizeFoodName(name)
  const terms = new Set<string>(key ? [key] : [])
  const excludes = new Set<string>()
  const seen = new Set<FoodEntry>()
  const visit = (e: FoodEntry | undefined) => {
    if (!e || seen.has(e)) return
    seen.add(e)
    for (const n of [e.name, ...(e.aliases ?? [])]) terms.add(normalizeFoodName(n))
    for (const x of e.excludes ?? []) excludes.add(normalizeFoodName(x))
    for (const m of e.members ?? []) visit(findFoodEntry(m) ?? { name: m })
  }
  visit(findFoodEntry(name))
  // 表示用の「（貝）」のような補足は照合に使わない
  const cleaned = [...terms].map((t) => t.replace(/[（(].*[)）]/g, '')).filter(Boolean)
  return { terms: [...new Set(cleaned)], excludes: [...excludes] }
}

/** 辞書にない「〇〇類」「〇〇系」のような大まかな言葉か */
export function looksLikeVagueGroup(name: string): boolean {
  const n = name.trim()
  return !findFoodEntry(n) && /(類|系|全般|もの|物)$/.test(n)
}

/** 一覧の検索（名前と別の書き方で探す） */
export function searchFoods(query: string): FoodEntry[] {
  const q = normalizeFoodName(query)
  if (!q) return []
  return entries.filter((e) =>
    [e.name, ...(e.aliases ?? [])].some((n) => normalizeFoodName(n).includes(q)),
  )
}

/** まとめた言葉の中身を、短い説明にする（例: しいたけ・しめじ・えのき ほか） */
export function membersSummary(e: FoodEntry, max = 3): string | null {
  if (!e.members?.length) return null
  const head = e.members.slice(0, max).join('・')
  return e.members.length > max ? `${head} ほか` : head
}
