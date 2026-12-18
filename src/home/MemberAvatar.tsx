import type { Member } from '@/schedule/types'

const sizes = { small: 'size-5', medium: 'size-6', large: 'size-8' }

// 略字に応じてねこ・うさぎ・くまの耳を描く。家族の並びが変わっても同じ絵になる。
const ears = [
  'M4 15 3 5Q3 2 6 4L14 9M28 15 29 5Q29 2 26 4L18 9',
  'M8 13C-1 -2 11 -5 14 10M24 13C33 -2 21 -5 18 10',
  'M5 14A5.8 5.8 0 1 1 13 9M27 14A5.8 5.8 0 1 0 19 9',
]

/** 既に名前を表示できる場所だけで名前に添える。絵は読み上げない。 */
export function MemberAvatar({
  member,
  size = 'medium',
}: {
  member: Pick<Member, 'color' | 'shortLabel'>
  size?: keyof typeof sizes
}) {
  const shape = (member.shortLabel?.codePointAt(0) ?? 0) % ears.length
  return (
    <svg
      aria-hidden
      viewBox="0 0 32 32"
      className={`inline-block shrink-0 align-middle ${sizes[size]}`}
      style={{ color: member.color }}
      fill="currentColor"
    >
      <g stroke="#263a35" strokeWidth="0.8" strokeOpacity="0.24">
        <path d={ears[shape]} />
        <ellipse cx="16" cy="18" rx="14.5" ry="12.5" />
      </g>
      <ellipse cx="16" cy="19" rx="11.2" ry="8.8" fill="#fff8e8" />
      <g fill="#283c35">
        <ellipse cx="11.5" cy="18" rx="1.3" ry="1.7" />
        <ellipse cx="20.5" cy="18" rx="1.3" ry="1.7" />
        <path d="M14 21Q16 20 18 21Q16 25 14 21" />
      </g>
      <path d="M8.5 21h1.8M21.7 21h1.8" stroke="#f6b0a1" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}
