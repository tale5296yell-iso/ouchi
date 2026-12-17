import { catalogSection, suggestGroceries } from './groceryCatalog'

describe('品名の候補', () => {
  it('打った文字に合うものを、家族が使った名前を先に出す（カタカナでもひらがなでも当たる）', () => {
    const used = [{ name: 'にんじんジュース', section: 'pantry' as const }]
    const names = suggestGroceries('ニンジン', used).map((s) => s.name)
    expect(names[0]).toBe('にんじんジュース')
    expect(names).toContain('にんじん')
  })

  it('何も打っていないときは、使った名前だけ。打った名前と同じものは出さない', () => {
    expect(suggestGroceries('', []).length).toBe(0)
    expect(suggestGroceries('', [{ name: '牛乳', section: 'dairy' }]).map((s) => s.name)).toEqual([
      '牛乳',
    ])
    expect(suggestGroceries('牛乳', []).map((s) => s.name)).not.toContain('牛乳')
  })

  it('一覧にある名前の売り場がわかる', () => {
    expect(catalogSection('ティッシュ')).toBe('household')
    expect(catalogSection('ふしぎな食材')).toBeNull()
  })
})
