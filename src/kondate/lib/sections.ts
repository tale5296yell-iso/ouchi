import type { SectionId } from '@/kondate/api/schema'

/* 売り場（店内を回る順）。絵文字には必ず文字を添えて表示する */
export const sections: Array<{ id: SectionId; emoji: string; label: string }> = [
  { id: 'produce', emoji: '🥬', label: '青果' },
  { id: 'meat', emoji: '🥩', label: '肉' },
  { id: 'fish', emoji: '🐟', label: '魚' },
  { id: 'dairy', emoji: '🥛', label: '乳製品・卵' },
  { id: 'bread', emoji: '🍞', label: 'パン・穀物' },
  { id: 'seasoning', emoji: '🧂', label: '調味料' },
  { id: 'pantry', emoji: '🥫', label: '乾物・缶詰' },
  { id: 'frozen', emoji: '🧊', label: '冷凍' },
  { id: 'household', emoji: '🧴', label: '日用品' },
]

export const sectionById = Object.fromEntries(sections.map((s) => [s.id, s])) as Record<
  SectionId,
  (typeof sections)[number]
>

/*
 * 手で追加した品目の売り場を推測する（見た目フェーズ用の簡易版）。
 * 本番では AI の名寄せ・分類（A3）に置き換える予定。
 */
const keywords: Array<[SectionId, string[]]> = [
  ['meat', ['肉', 'ひき', 'ベーコン', 'ハム', 'ソーセージ']],
  ['fish', ['魚', '鮭', 'さけ', 'さば', 'えび', 'いか', 'たこ', 'まぐろ', 'しらす', 'あさり']],
  ['dairy', ['牛乳', 'ヨーグルト', 'チーズ', 'バター', '卵', 'たまご', '生クリーム']],
  ['bread', ['パン', '米', 'ごはん', '麺', 'うどん', 'そば', 'パスタ', 'スパゲッティ']],
  [
    'seasoning',
    [
      '醤油',
      'しょうゆ',
      '味噌',
      'みそ',
      '塩',
      '砂糖',
      '酢',
      '油',
      'ソース',
      'ケチャップ',
      'マヨネーズ',
      'だし',
      'つゆ',
    ],
  ],
  ['pantry', ['缶', 'ツナ', 'のり', '海苔', '乾', 'ルウ', '粉']],
  ['frozen', ['冷凍', 'アイス']],
  ['household', ['ティッシュ', 'トイレット', '洗剤', 'ラップ', 'ゴミ袋', 'シャンプー', '電池']],
]

export function guessSection(name: string): SectionId {
  for (const [id, words] of keywords) {
    if (words.some((w) => name.includes(w))) return id
  }
  return 'produce'
}
