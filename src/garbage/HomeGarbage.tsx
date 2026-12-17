import { useEffect, useState } from 'react'

import { api } from '@/lib/api'
import { Card, Row, Section } from '@/ui/ui'
import { addDays, type GarbageData, todayYmd } from './types'

/** ホームの「ゴミ出し」：今日と明日に出すゴミ。決まりが無ければ出さない */
export function HomeGarbage({ now = Date.now() }: { now?: number }) {
  const [data, setData] = useState<GarbageData | null>(null)
  useEffect(() => {
    let live = true
    api<GarbageData>('/garbage?days=2')
      .then((d) => live && setData(d))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])
  if (!data || data.rules.length === 0) return null
  const today = todayYmd(now)
  const tomorrow = addDays(today, 1)
  const on = (d: string) => data.days.find((x) => x.date === d)?.names ?? []
  return (
    <Section id="home-garbage" title="ゴミ出し">
      <Card>
        {(
          [
            ['今日', on(today)],
            ['明日', on(tomorrow)],
          ] as const
        ).map(([label, names]) => (
          <Row key={label} aside={names.length > 0 ? names.join('、') : 'なし'}>
            {label}
          </Row>
        ))}
      </Card>
    </Section>
  )
}
