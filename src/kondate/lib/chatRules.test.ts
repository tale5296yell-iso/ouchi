import { detectIntent, extractItems, ruleReply } from './chatRules'

describe('AI を使わない「AI に頼む」の読み取り', () => {
  it('家にあるものを読み取る', () => {
    const r = ruleReply('今家には、卵、小松菜、ニンジン、焼きそばの麺があります。登録しておいて')
    expect(r.kind).toBe('pantry')
    expect(r.items.map((i) => i.name)).toEqual(['卵', '小松菜', 'にんじん', '焼きそばの麺'])
  })

  it('買い物リストへの追加を読み取り、「と」で分ける（ひらがなの中の「と」は分けない）', () => {
    const r = ruleReply('牛乳と食パンとさといもを買い物リストに追加して')
    expect(r.kind).toBe('shopping')
    expect(r.items.map((i) => i.name)).toEqual(['牛乳', '食パン', 'さといも'])
  })

  it('数と単位を読み取り、売り場を推測する', () => {
    const [milk] = extractItems('牛乳2本')
    expect(milk).toMatchObject({ name: '牛乳', quantity: 2, unit: '本', section: 'dairy' })
  })

  it('何をしたいかわからないときは案を作らない', () => {
    expect(detectIntent('こんにちは')).toBeNull()
    const r = ruleReply('こんにちは')
    expect(r.kind).toBeNull()
    expect(r.text).toContain('AI を使えない')
  })
})
