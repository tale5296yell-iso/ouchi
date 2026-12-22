import { aisleIds, ShoppingSectionIdSchema, sectionIds } from '@/kondate/api/schema'
import { aisleFor, groupByAisle } from './aisles'

describe('買い物の売り場', () => {
  it.each([
    ['野菜・果物', 'vegetables', ['トマト', 'りんご', 'すいか', 'ベビーリーフ']],
    [
      '肉・魚',
      'meatFish',
      ['豚肉', 'まぐろ', '鮭', '鶏もも', '豚バラ', 'サーモン', 'エビ', '海老', '鯖', '鯛'],
    ],
    ['冷蔵', 'chilled', ['牛乳', '豆腐', '納豆', '惣菜']],
    ['パン・シリアル', 'bakery', ['食パン', 'グラノーラ', 'シリアル']],
    ['冷凍食品・アイス', 'freezer', ['冷凍うどん', '冷凍えび', 'アイスクリーム']],
    ['お米・麺・粉もの', 'staples', ['お米', 'そうめん', '薄力粉', 'パン粉', 'パックごはん']],
    [
      '調味料・レトルト・乾物',
      'groceries',
      [
        '料理酒',
        'レトルトカレー',
        'しょうゆ',
        'のり',
        '米酢',
        'お茶漬けの素',
        '赤ワインビネガー',
        'ココナッツミルク',
      ],
    ],
    ['お菓子・おつまみ', 'snacks', ['チョコ', 'おつまみ', 'ﾎﾟﾃﾄﾁｯﾌﾟｽ']],
    ['飲料・お酒', 'drinks', ['麦茶', 'ビール', 'アイスコーヒー', 'ジュース']],
    ['日用品・消耗品', 'supplies', ['ティッシュ', '洗剤', '歯みがき粉']],
    ['子ども・ヘルスケア・雑貨', 'care', ['おむつ', '絆創膏', '粉ミルク', '文房具']],
  ] as const)('%sを品名から選ぶ', (_, id, names) => {
    for (const name of names) expect(aisleFor(name), name).toBe(id)
  })

  it('旧分類を残したまま、献立・毎週の品・手動の品を同じ売り場に並べる', () => {
    const items = [
      { name: 'お米', section: 'bread' },
      { name: '卵', section: 'dairy' },
      { name: '納豆', section: 'produce' },
      { name: '卵', section: 'chilled' },
      { name: '冷凍うどん', section: 'bread' },
      { name: 'コーヒー', section: 'pantry' },
    ] as const
    expect(groupByAisle([...items])).toEqual([
      { id: 'chilled', rows: items.slice(1, 4) },
      { id: 'freezer', rows: [items[4]] },
      { id: 'staples', rows: [items[0]] },
      { id: 'drinks', rows: [items[5]] },
    ])
  })
  it('手動で選んだ売り場は自動分類より優先し、旧分類も同期できる', () => {
    for (const id of aisleIds) expect(aisleFor('冷凍うどん', id)).toBe(id)
    for (const id of [...aisleIds, ...sectionIds]) {
      expect(ShoppingSectionIdSchema.parse(id)).toBe(id)
      expect(aisleIds).toContain(aisleFor('品物', id))
    }
    expect(ShoppingSectionIdSchema.safeParse('unknown').success).toBe(false)
  })
})
