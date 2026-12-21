import { describe, expect, it } from 'vitest'
import { matchesGuide } from './guideSearch'

describe('matchesGuide', () => {
  it('空・空白だけなら全件に当たる', () => {
    expect(matchesGuide('', '何でも')).toBe(true)
    expect(matchesGuide('  　 ', '何でも')).toBe(true)
  })

  it('従来どおり部分一致・大小文字・全角半角・カタカナ/ひらがなを吸収する', () => {
    expect(matchesGuide('予定', '予定を追加する')).toBe(true)
    expect(matchesGuide('ＬＩＮＥ', 'line で送る')).toBe(true)
    expect(matchesGuide('カレンダー', 'かれんだーを見る')).toBe(true)
    expect(matchesGuide('追加', '予定を追加する')).toBe(true)
    expect(matchesGuide('削除', '予定を追加する')).toBe(false)
  })

  it('複数語は AND', () => {
    expect(matchesGuide('予定 追加', '予定を追加する')).toBe(true)
    expect(matchesGuide('予定 削除', '予定を追加する')).toBe(false)
    expect(matchesGuide('予定　追加', '予定を追加する')).toBe(true)
  })

  it('言い換えを双方向に扱う', () => {
    expect(matchesGuide('クルマ', '車を予約する')).toBe(true)
    expect(matchesGuide('くるま', '車を予約する')).toBe(true)
    expect(matchesGuide('車', 'クルマを予約する')).toBe(true)
    expect(matchesGuide('かいもの', '買い物リスト')).toBe(true)
    expect(matchesGuide('買い物', 'かいものリスト')).toBe(true)
    expect(matchesGuide('ゴミ', 'ごみ出しの日')).toBe(true)
    expect(matchesGuide('ごみ', 'ゴミ出しの日')).toBe(true)
    expect(matchesGuide('こんだて', '今日の献立')).toBe(true)
    expect(matchesGuide('献立', 'こんだてを決める')).toBe(true)
    expect(matchesGuide('todo', 'やることを足す')).toBe(true)
    expect(matchesGuide('やること', 'ToDo を足す')).toBe(true)
    expect(matchesGuide('スマホ', 'スマートフォンに入れる')).toBe(true)
    expect(matchesGuide('スマートフォン', 'スマホに入れる')).toBe(true)
    expect(matchesGuide('もちもの', '持ち物を確認')).toBe(true)
    expect(matchesGuide('持ち物', 'もちものを確認')).toBe(true)
    expect(matchesGuide('よてい', '予定を追加')).toBe(true)
    expect(matchesGuide('予定', 'よていを追加')).toBe(true)
  })

  it('語の一部が言い換えでも当たる', () => {
    expect(matchesGuide('ゴミ出し', 'ごみ出しの日')).toBe(true)
    expect(matchesGuide('クルマの予約', '車の予約')).toBe(true)
  })

  it('言い換えと複数語を組み合わせても AND を保つ', () => {
    expect(matchesGuide('クルマ よてい', '車と予定')).toBe(true)
    expect(matchesGuide('クルマ よてい', '車だけ')).toBe(false)
  })

  it('関係のない文には当たらない', () => {
    expect(matchesGuide('クルマ', '予定を追加')).toBe(false)
    expect(matchesGuide('かいもの', '予定を追加')).toBe(false)
  })

  it('短い入力でも壊れない', () => {
    expect(matchesGuide('車', '車を予約')).toBe(true)
    expect(matchesGuide('車', '予約')).toBe(false)
    expect(matchesGuide('に', '予定に追加')).toBe(true)
    expect(matchesGuide('a', 'Abc')).toBe(true)
    expect(matchesGuide('ー', 'カレンダー')).toBe(true)
  })
})
