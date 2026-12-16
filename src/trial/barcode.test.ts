import { isValidJan } from './barcode'

describe('JAN のチェックデジット', () => {
  it('正しい JAN・EAN-8・UPC-A は通す', () => {
    expect(isValidJan('4901234567894')).toBe(true)
    expect(isValidJan('49123456')).toBe(true)
    expect(isValidJan('036000291452')).toBe(true)
  })

  it('1桁違い・桁数違い・数字以外は捨てる', () => {
    expect(isValidJan('4901234567895')).toBe(false)
    expect(isValidJan('490123456789')).toBe(false)
    expect(isValidJan('49012345678a4')).toBe(false)
    expect(isValidJan('')).toBe(false)
  })
})
