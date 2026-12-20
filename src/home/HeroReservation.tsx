import { ChevronRight } from 'lucide-react'

import type { Member } from '@/schedule/types'
import { MemberAvatar } from './MemberAvatar'

/** 車が描かれるときは左上、予約中は路面に表示する。次の予約の情報だけを使う。 */
export function HeroReservation({
  strip,
  showCar,
  time,
  by,
  member,
  onClick,
}: {
  strip: boolean
  showCar: boolean
  time: string
  by?: string
  member?: Member
  onClick?: () => void
}) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`hero-reservation ${strip ? 'hero-reservation-strip' : 'hero-reservation-compact'} ${onClick ? 'hero-press' : ''}`}
    >
      <span className="hero-reservation-label">
        <span className="sr-only">次の車の予約</span>
        <span aria-hidden>{showCar ? '車の予約' : '次の予約'}</span>
      </span>
      <b className="hero-reservation-time">{time}</b>
      <span className="hero-reservation-who">
        {member && <MemberAvatar member={member} size="small" />}
        <span className="truncate">
          <span className="sr-only">予約者 </span>
          {by}
        </span>
      </span>
      {onClick && <ChevronRight aria-hidden className="size-4 shrink-0" />}
    </Tag>
  )
}
