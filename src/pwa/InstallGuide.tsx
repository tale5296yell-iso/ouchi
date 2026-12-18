import { CircleCheck, Download, EllipsisVertical, Share } from 'lucide-react'

import type { Platform } from './install'

/*
 * 「ホーム画面に追加」の手順（こんだての src/pwa/InstallGuide.tsx と同じ考え方）。
 * 表示は props だけで決まる。iOS は手順を文字で、Android・PC はブラウザの申し出があればボタンで出す。
 */
type Props = {
  platform: Platform
  standalone: boolean
  canPrompt: boolean
  onPrompt: () => void
}

export function InstallGuide({ platform, standalone, canPrompt, onPrompt }: Props) {
  if (standalone) {
    return (
      <p className="flex items-center gap-2 font-bold">
        <CircleCheck aria-hidden className="size-5 shrink-0 text-home" />
        ホーム画面から開いています
      </p>
    )
  }

  if (platform === 'in-app') {
    return (
      <div className="flex flex-col gap-2">
        <p>LINE などのアプリの中の画面からは、ホーム画面に追加できません。</p>
        <p>
          メニューから「Safari で開く」（Android は「Chrome
          で開く」などブラウザで開く項目）を選んでから、追加してください。
        </p>
      </div>
    )
  }

  if (platform === 'ios') {
    return (
      <div className="flex flex-col gap-3">
        <ol className="flex list-decimal flex-col gap-2 pl-6">
          <li>
            Safari の<span className="font-bold">「…」ボタン</span>または
            <span className="mx-1 inline-flex items-center gap-1 font-bold">
              <Share aria-hidden className="size-4" />
              共有ボタン
            </span>
            をタップ
          </li>
          <li>
            <span className="font-bold">「ホーム画面に追加」</span>を選ぶ
          </li>
          <li>
            <span className="font-bold">「追加」</span>をタップ
          </li>
        </ol>
        <p className="text-sm text-ink/70">Safari とホーム画面のアプリでは、ログインが別々です。</p>
      </div>
    )
  }

  // Android と PC
  return canPrompt ? (
    <button
      type="button"
      onClick={onPrompt}
      className="inline-flex min-h-11 items-center gap-2 self-start rounded-xl bg-(--tab-strong) px-4 font-bold text-on-strong"
    >
      <Download aria-hidden className="size-5" />
      {platform === 'android' ? 'ホーム画面に追加' : 'アプリとしてインストール'}
    </button>
  ) : (
    <p>
      ブラウザの
      <span className="mx-1 inline-flex items-center gap-1 font-bold">
        <EllipsisVertical aria-hidden className="size-4" />
        メニュー
      </span>
      から「ホーム画面に追加」または「アプリをインストール」を選んでください。
    </p>
  )
}
