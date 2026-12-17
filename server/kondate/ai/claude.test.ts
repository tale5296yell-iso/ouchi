import { AiChatSchema } from './chat'
import { toOutputSchema } from './claude'
import { AiRecipeSchema } from './parse'

/*
 * 構造化出力に送る JSON スキーマが、Claude の API に受け付けられる形か。
 * テストでは Claude を偽物にしているので、ここで「送る形」だけは確かめておく
 * （integer の minimum/maximum で 400 になったことがある）。
 */

const unsupported = [
  '$schema',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'minLength',
  'maxLength',
  'minItems',
  'maxItems',
  'pattern',
]

function walk(node: unknown, visit: (obj: Record<string, unknown>) => void) {
  if (Array.isArray(node)) for (const n of node) walk(n, visit)
  else if (node && typeof node === 'object') {
    visit(node as Record<string, unknown>)
    for (const v of Object.values(node)) walk(v, visit)
  }
}

describe.each([
  ['レシピの取り込み', AiRecipeSchema],
  ['AI に頼む', AiChatSchema],
])('%s の出力スキーマ', (_name, schema) => {
  const json = toOutputSchema(schema)

  it('API が受け付けない指定を含まない', () => {
    walk(json, (obj) => {
      for (const k of unsupported) expect(obj).not.toHaveProperty(k)
    })
  })

  it('型が複数ある項目（anyOf・型の配列）が API の上限（16）より十分少ない', () => {
    // 2026-11-27: nullable を20個にしたら、本番で毎回 400 になった
    let unions = 0
    walk(json, (obj) => {
      if (obj.anyOf || obj.oneOf || Array.isArray(obj.type)) unions++
    })
    expect(unions).toBeLessThanOrEqual(12)
  })

  it('文法が大きくなりすぎない（本番で通った大きさ以下）', () => {
    // 2026-11-27: 変更・削除を足して オブジェクト11・項目56・enum 513バイトにしたら、
    // "The compiled grammar is too large" で毎回 400 になった。通っていたのは オブジェクト7・項目31・enum 293バイト
    let objects = 0
    let props = 0
    let enumBytes = 0
    walk(json, (obj) => {
      if (obj.type === 'object') {
        objects++
        props += Object.keys(obj.properties as object).length
      }
      if (Array.isArray(obj.enum)) enumBytes += new TextEncoder().encode(obj.enum.join('')).length
    })
    expect(objects).toBeLessThanOrEqual(7)
    expect(props).toBeLessThanOrEqual(36)
    expect(enumBytes).toBeLessThanOrEqual(300)
  })

  it('オブジェクトはすべて additionalProperties: false で、項目はすべて required', () => {
    walk(json, (obj) => {
      if (obj.type !== 'object') return
      expect(obj.additionalProperties).toBe(false)
      expect([...(obj.required as string[])].sort()).toEqual(
        Object.keys(obj.properties as object).sort(),
      )
    })
  })
})
