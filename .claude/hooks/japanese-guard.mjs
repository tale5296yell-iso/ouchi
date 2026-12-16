#!/usr/bin/env node
// 応答を終える前に、このターンの Claude の文章が日本語かを確かめる（Stop フック）。
// 英語が中心なら止めて、日本語で書き直させる。CLAUDE.md の「すべて日本語で書く」を守るための仕組み。
// コード・コマンド・URL・パスは数えない（英語のままでよい物）。
import { readFileSync } from 'node:fs'

const MIN_LATIN = 40 // これより英字が少なければ判定しない（短い一言・コードだけの応答）
const MIN_JA_RATIO = 0.35 // 日本語の文字の割合がこれ未満なら英語とみなす

/** 日本語の文字の割合を返す。英字が少ないときは null（判定しない）。 */
export function japaneseRatio(text) {
  const prose = text
    .replace(/```[\s\S]*?```/g, ' ') // コードブロック
    .replace(/`[^`\n]*`/g, ' ') // インラインのコード
    .replace(/https?:\/\/\S+/g, ' ') // URL
    .replace(/[\w.-]*[/\\][\w./\\-]+/g, ' ') // パス
  const ja = (prose.match(/[぀-ヿ㐀-鿿ｦ-ﾟ]/g) ?? []).length
  const latin = (prose.match(/[A-Za-z]/g) ?? []).length
  if (latin < MIN_LATIN) return null
  return ja / (ja + latin / 4) // 英語は1語≒4〜5文字なので、文字数を語の数に近づけて比べる
}

/** トランスクリプトから、最後の人の発言より後の Claude の文章をまとめる。 */
function textOfThisTurn(transcriptPath) {
  const lines = readFileSync(transcriptPath, 'utf8').split('\n').filter(Boolean)
  const texts = []
  for (let i = lines.length - 1; i >= 0; i--) {
    let entry
    try {
      entry = JSON.parse(lines[i])
    } catch {
      continue
    }
    const msg = entry.message
    if (!msg) continue
    const content = Array.isArray(msg.content) ? msg.content : [{ type: 'text', text: msg.content }]
    if (msg.role === 'user' && entry.type === 'user') {
      const isToolResult = content.some((c) => c?.type === 'tool_result')
      if (!isToolResult && !entry.isMeta) break // 人の発言に着いたら終わり
      continue
    }
    if (msg.role === 'assistant') {
      for (const c of content) if (c?.type === 'text' && c.text) texts.unshift(c.text)
    }
  }
  return texts.join('\n')
}

function main() {
  let input
  try {
    input = JSON.parse(readFileSync(0, 'utf8'))
  } catch {
    return
  }
  // 書き直しを1度求めた後は止めない（誤判定で終われなくなるのを防ぐ）
  if (input.stop_hook_active) return
  let text = typeof input.last_assistant_message === 'string' ? input.last_assistant_message : ''
  try {
    if (input.transcript_path) text = textOfThisTurn(input.transcript_path) || text
  } catch {
    // 読めなければ last_assistant_message だけで判定する
  }
  const ratio = japaneseRatio(text)
  if (ratio === null || ratio >= MIN_JA_RATIO) return
  process.stdout.write(
    JSON.stringify({
      decision: 'block',
      reason:
        '【日本語のルール違反】このターンの応答が英語で書かれています。CLAUDE.md の最優先の決まりにより、ユーザーに見える文章はすべて日本語で書きます。同じ内容を、日本語で最初から書き直して応答してください（コード・コマンド・ファイル名・固有名詞だけは英語のままでよい）。',
    }),
  )
}

if (import.meta.url === `file://${process.argv[1]}`) main()
