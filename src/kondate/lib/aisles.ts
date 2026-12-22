import {
  type AisleId,
  aisleIds,
  type Ingredient,
  type SectionId,
  type ShoppingSectionId,
} from '@/kondate/api/schema'
import { normalizeFoodName } from './foodCatalog'
import { catalogSection } from './groceryCatalog'
import { guessSection } from './sections'

export const aisles = {
  vegetables: { emoji: '🥬', label: '野菜・果物' },
  meatFish: { emoji: '🥩', label: '肉・魚' },
  chilled: { emoji: '🥛', label: '冷蔵' },
  bakery: { emoji: '🍞', label: 'パン・シリアル' },
  freezer: { emoji: '🧊', label: '冷凍食品・アイス' },
  staples: { emoji: '🍚', label: 'お米・麺・粉もの' },
  groceries: { emoji: '🧂', label: '調味料・レトルト・乾物' },
  snacks: { emoji: '🍪', label: 'お菓子・おつまみ' },
  drinks: { emoji: '🍹', label: '飲料・お酒' },
  supplies: { emoji: '🧴', label: '日用品・消耗品' },
  care: { emoji: '🩹', label: '子ども・ヘルスケア・雑貨' },
} satisfies Record<AisleId, { emoji: string; label: string }>

export const shoppingAisles = aisleIds.map((id) => ({ id, ...aisles[id] }))

// 旧版や在庫に渡す9分類。材料名から肉と魚などを区別できる時はその値を使う。
export const legacySections: Record<AisleId, SectionId> = {
  vegetables: 'produce',
  meatFish: 'meat',
  chilled: 'dairy',
  bakery: 'bread',
  freezer: 'frozen',
  staples: 'bread',
  groceries: 'seasoning',
  snacks: 'pantry',
  drinks: 'pantry',
  supplies: 'household',
  care: 'household',
}

const previous: Record<SectionId, AisleId> = {
  produce: 'vegetables',
  meat: 'meatFish',
  fish: 'meatFish',
  dairy: 'chilled',
  bread: 'bakery',
  frozen: 'freezer',
  seasoning: 'groceries',
  pantry: 'groceries',
  household: 'supplies',
}

// 旧「パン・穀物」「乾物・缶詰」など、複数の売り場にまたがっていた品を品名で振り分ける。
// 複合語は先に判定する（冷凍うどん、パン粉、料理酒など）。
const rules: [AisleId, RegExp][] = [
  [
    'care',
    /おむつ|おしりふき|べびー(?!りーふ|こーん)|離乳食|粉みるく|哺乳|子ども|子供|絆創膏|ばんそうこう|ますく|風邪薬|目薬|医薬|薬局|さぷり|体温計|生理用品|文具|文房具|のーと|鉛筆|雑貨/,
  ],
  [
    'supplies',
    /洗剤|石けん|せっけん|日用品|消耗品|しゃんぷー|歯みがき|歯磨き|歯ぶらし|ごみ袋|てぃっしゅ|といれっと|きっちんぺーぱー|柔軟剤|洗顔|らっぷ|すぽんじ|電池/,
  ],
  ['drinks', /あいすこーひー|あいすてぃー|かふぇらて|かふぇおれ|まうんとれーにあ/],
  ['freezer', /冷凍|れいとう|あいす|しゃーべっと/],
  [
    'groceries',
    /びねがー|わいん酢|茶漬け|茶づけ|ここなっつみるく|ここなっつおいる|料理酒|料理用|調味料|けちゃっぷ|缶づめ|かんづめ|のり佃煮|ふりかけ|和風だし|だしの素|焼きそばそーす|ぴーなっつばたー|れとると|乾物|缶詰|さば缶|鯖缶|つな缶|粉末だし|米酢|米油|ぱすたそーす|焼肉のたれ/,
  ],
  [
    'snacks',
    /お菓子|おかし|菓子(?!ぱん)|おつまみ|おやつ|ちょこ|くっきー|びすけっと|すなっく|ぽてち|ぽてとちっぷ|せんべい|煎餅|ぐみ|きゃんでぃ|なっつ|ちーたら|するめ/,
  ],
  [
    'drinks',
    /飲料|飲み物|じゅーす|こーひー|お茶|緑茶|麦茶|紅茶|烏龍茶|うーろん茶|炭酸|こーら|みねらるうぉーたー|^水$|^酒$|^おちゃ$|^茶$|^ここあ$|びーる|はいぼーる|ちゅーはい|わいん|焼酎|日本酒|お酒|れもんさわー/,
  ],
  [
    'staples',
    /米(?:$|[0-9])|白米|玄米|お米|ごはん|ご飯|ぱっく飯|米粉|小麦粉|薄力粉|中力粉|強力粉|片栗粉|ぱん粉|粉もの|ほっとけーきみっくす|麺|うどん|そば|そうめん|らーめん|ぱすた|すぱげ|まかろに|^もち$/,
  ],
  [
    'meatFish',
    /(?:鶏|とり|豚|ぶた|牛)(?:肉|もも|むね|胸|ばら|ろーす|ひき|こま|切り落とし)|さーもん|ささみ|[鯖鯛鰤鮭鱈]|海老|えび/,
  ],
  ['bakery', /ぱん|しりある|ぐらのーら|おーとみーる|べーぐる|くろわっさん/],
  ['vegetables', /すいか|べびーりーふ|ぱいなっぷる|ぱいんあっぷる|べびーこーん/],
  [
    'chilled',
    /冷蔵|なっとう|納豆|豆腐|油揚げ|厚揚げ|惣菜|そうざい|牛乳|よーぐると|ちーず|ばたー|卵|たまご/,
  ],
]

type Product = { name: string; section: ShoppingSectionId }

export function aisleFor(name: string, section?: ShoppingSectionId): AisleId {
  if (section && Object.hasOwn(aisles, section)) return section as AisleId
  const key = normalizeFoodName(name)
  if (section === 'frozen' && !/^あいす(こーひー|てぃー)/.test(key)) return 'freezer'
  const match = rules.find(([, pattern]) => pattern.test(key))
  if (match) return match[0]
  // 旧版で品名が辞書になければ青果になっていた。新しい候補も含めて補う。
  const old = section && Object.hasOwn(previous, section) ? (section as SectionId) : undefined
  const hint = old && old !== 'produce' ? old : (catalogSection(name) ?? guessSection(name))
  return previous[hint]
}

export function ingredientAisle(i: Pick<Ingredient, 'name' | 'section' | 'aisle'>): AisleId {
  return i.aisle ?? aisleFor(i.name, i.section)
}

export function recipeSections(name: string, aisle: AisleId) {
  const hint = catalogSection(name) ?? guessSection(name)
  const section = previous[hint] === aisle ? hint : legacySections[aisle]
  return { section, aisle }
}

export function groupByAisle<T extends Product>(items: T[]) {
  const groups = new Map<AisleId, T[]>()
  for (const item of items) {
    const id = aisleFor(item.name, item.section)
    const rows = groups.get(id)
    if (rows) rows.push(item)
    else groups.set(id, [item])
  }
  return aisleIds.flatMap((id) => {
    const rows = groups.get(id)
    return rows ? [{ id, rows }] : []
  })
}
