/** JAN（EAN-13・EAN-8）と UPC-A のチェックデジットが合うか（画面とサーバーの両方で使う） */
export function isValidJan(code: string): boolean {
  if (!/^(\d{8}|\d{12}|\d{13})$/.test(code)) return false
  const digits = [...code].map(Number)
  const check = digits.pop() as number
  // 右から数えて奇数番目（チェックデジットを除く）に3を掛ける
  const sum = digits.reverse().reduce((s, d, i) => s + d * (i % 2 === 0 ? 3 : 1), 0)
  return (10 - (sum % 10)) % 10 === check
}
