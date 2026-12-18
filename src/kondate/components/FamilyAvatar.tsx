import { memberInk } from '@/family/colors'
import type { Member } from '@/kondate/api/schema'
import { cn } from '@/kondate/lib/utils'

/* 家族のアバター。色だけで見分けさせず、名前の頭文字を必ず出す。色はおうちの members の色（#rrggbb） */

type Props = {
  member: Pick<Member, 'name' | 'color'>
  size?: 'sm' | 'md' | 'lg'
  className?: string
  /** 名前を読み上げる（一覧の中など、隣に名前がないとき） */
  labelled?: boolean
}

export function FamilyAvatar({ member, size = 'md', className, labelled = false }: Props) {
  const initial = Array.from(member.name.trim())[0] ?? '?'
  const a11y = labelled
    ? ({ role: 'img', 'aria-label': member.name } as const)
    : ({ 'aria-hidden': true } as const)
  return (
    <span
      {...a11y}
      style={{ backgroundColor: member.color, color: memberInk(member.color) }}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full font-bold ring-2 ring-card dark:ring-white/60',
        size === 'sm' && 'size-7 text-sm',
        size === 'md' && 'size-10 text-base',
        size === 'lg' && 'size-14 text-xl',
        className,
      )}
    >
      {initial}
    </span>
  )
}
