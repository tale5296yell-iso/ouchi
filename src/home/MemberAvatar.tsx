import { AnimalFace } from '@/family/AnimalFace'
import { avatarGroups, isAvatarKey } from '@/family/avatarCatalog'
import { memberInk } from '@/family/colors'
import { PersonFace } from '@/family/PersonFace'
import type { Member } from '@/schedule/types'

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
  return (
    <svg
      aria-hidden
      viewBox="0 0 64 64"
      className={`inline-block shrink-0 align-middle ${sizes[size]}`}
      style={{ color }}
    >
      <circle cx="32" cy="32" r="32" fill="currentColor" />
      {isAvatarKey(avatarKey) ? (
        <>
          <circle cx="32" cy="32" r="29" fill="#fffaf1" opacity=".8" />
          {Object.hasOwn(avatarGroups.動物, avatarKey) ? (
            <AnimalFace kind={avatarKey} />
          ) : (
            <PersonFace kind={avatarKey} />
          )}
        </>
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
