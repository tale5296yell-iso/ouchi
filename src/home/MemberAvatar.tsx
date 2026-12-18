import { useState } from 'react'
import { isAvatarKey } from '@/family/avatarCatalog'
import { memberInk } from '@/family/colors'
import type { Member } from '@/schedule/types'

// サーバーでも使う一覧には画像を含めず、画面でだけ保存キーに対応する絵を引く。
const portraits = import.meta.glob<string>('../family/avatars/avatar-*.webp', {
  eager: true,
  import: 'default',
  query: '?no-inline',
})

const sizes = {
  small: 'size-5',
  medium: 'size-6',
  large: 'size-8',
  choice: 'size-[40px]',
  preview: 'size-[54px]',
}

/** 名前を表示できる場所だけに添える。絵を選ぶまでは従来の1文字を使う。 */
export function MemberAvatar({
  member,
  size = 'medium',
}: {
  member: Pick<Member, 'color' | 'shortLabel' | 'avatarKey'>
  size?: keyof typeof sizes
}) {
  const { avatarKey, shortLabel, color } = member
  const src = isAvatarKey(avatarKey)
    ? portraits[`../family/avatars/avatar-${avatarKey}.webp`]
    : null
  const [failedSrc, setFailedSrc] = useState<string>()
  return (
    <svg
      aria-hidden
      viewBox="0 0 64 64"
      className={`inline-block shrink-0 align-middle ${sizes[size]}`}
      style={{ color }}
    >
      <circle cx="32" cy="32" r="32" fill="currentColor" />
      {src && src !== failedSrc ? (
        <image
          href={src}
          transform="translate(3 3)"
          width="58"
          height="58"
          clipPath="circle(29px at 29px 29px)"
          onError={() => setFailedSrc(src)}
        />
      ) : (
        <text
          x="32"
          y="45"
          fontSize="36"
          fontWeight="bold"
          textAnchor="middle"
          fill={memberInk(color)}
        >
          {shortLabel || '？'}
        </text>
      )}
    </svg>
  )
}
