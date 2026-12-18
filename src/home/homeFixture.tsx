import type { ComponentProps } from 'react'
import type { Me } from '@/auth/useMe'
import { dateInput } from '@/schedule/date'
import { HomeHero as Hero } from './HomeHero'
import { HomeToday as Today } from './HomeToday'
import { useHomeFeed } from './useHomeFeed'

export { KONDATE_URL } from './HomeToday'
export const homeMe: Me = {
  user: { id: 'u1', loginId: 'example', displayName: 'テスト' },
  isAdmin: false,
  member: {
    id: 'm1',
    family: { id: 'f1', name: '家族' },
    role: 'adult',
    color: '#aaa',
    shortLabel: 'テ',
    displayName: 'テスト',
  },
}
export function homeResponse(events: unknown[] = [], cars: unknown[] = [], pairs: unknown[] = []) {
  return Response.json({
    viewer: { userId: 'u1', memberId: 'm1', familyId: 'f1' },
    date: dateInput(Math.floor(Date.now() / 1000)),
    events,
    cars,
    pairs,
  })
}
export function HomeHero(props: Omit<ComponentProps<typeof Hero>, 'feed'>) {
  const feed = useHomeFeed(homeMe, () => {})
  return <Hero {...props} feed={feed} />
}
export function HomeToday(props: Omit<ComponentProps<typeof Today>, 'feed'>) {
  const feed = useHomeFeed(homeMe, () => {})
  return <Today {...props} feed={feed} />
}
