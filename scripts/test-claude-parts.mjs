// GitHub への通信を行わず、分野別レビューから自動修正へ渡す内容を検査する。
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { claudeResult } from '../.github/scripts/ai-fix.mjs'

const head = 'a'.repeat(40)
const part = (scope, ...required) => ({ scope, head, complete: true, required })
const first = () => [
  part('storage'),
  part('api'),
  part('ui'),
  part('regression'),
  null,
  part('overall'),
]
const collect = (input) => claudeResult(JSON.stringify(input), head)
const rejects = (input) => assert.throws(() => collect(input), /Claude の結果を確認できない/)

test('全分野と全体の必須指摘を、順序と改行を保って連番にする', () => {
  assert.deepEqual(collect(first()), { head, complete: true, required: [], texts: [] })
  const data = first()
  data[0].required = ['互換性', '競合\n再現手順']
  data[3].required = ['既存の動作']
  data[5].required = ['全体の整合性']
  assert.deepEqual(collect(data), {
    head,
    complete: true,
    required: [1, 2, 3, 4],
    texts: ['互換性', '競合\n再現手順', '既存の動作', '全体の整合性'],
  })
})

test('不足分に限って再確認し、完了済みの分野と全体の指摘も残す', () => {
  const data = first()
  data[0].required = ['保存処理']
  data[1] = null
  data[3] = null
  data[4] = { ...part('retry', '再確認の指摘'), covers: ['regression', 'api'] }
  data[5].required = ['全体の指摘']
  assert.deepEqual(collect(data).texts, ['保存処理', '再確認の指摘', '全体の指摘'])
  for (const covers of [
    undefined,
    'api',
    [],
    ['api'],
    ['api', 'api'],
    ['api', 'ui'],
    ['api', 'regression', 'ui'],
  ]) {
    data[4].covers = covers
    rejects(data)
  }
  data[4] = null
  rejects(data)
})

test('空欄の不一致、全体確認なし、順序の違い、単独の分野別回答は処理しない', () => {
  const data = first()
  rejects(data.slice(0, 5))
  rejects([...data, null])
  rejects(data.with(4, { ...part('retry'), covers: [] }))
  rejects(data.with(5, null))
  rejects(data.with(1, data[2]).with(2, data[1]))
  rejects(data.with(3, data[0]))
  rejects(data.with(5, { ...part('overall'), covers: ['api'] }))
  rejects(part('api'))
})

test('どの段階でも、別の版・未完了・不正な指摘が1つあれば全体を停止する', () => {
  for (const i of [0, 1, 2, 3, 4, 5]) {
    const data = first()
    if (i === 4) {
      data[1] = null
      data[4] = { ...part('retry'), covers: ['api'] }
    }
    for (const patch of [
      { head: 'b'.repeat(40) },
      { head: undefined },
      { complete: false },
      { complete: 'true' },
      { scope: undefined },
      { required: undefined },
      { required: '指摘' },
      { required: ['有効', '　\n'] },
      { required: [false] },
    ])
      rejects(data.with(i, { ...data[i], ...patch }))
  }
})

test('構文エラーでも回答本文を漏らさない', () => {
  assert.throws(() => claudeResult('[{"非公開の回答":}', head), {
    message: 'Claude の結果を確認できない',
  })
})
