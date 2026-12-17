import { CloudOff, RefreshCw } from 'lucide-react'

import { Badge } from '@/kondate/components/ui/badge'

/*
 * 同期の状態。オフライン中か、送信待ち（outbox）があるときだけ出す（何もなければ何も出さない）。
 */
type Props = { offline: boolean; pending: number }

export function SyncStatusBadge({ offline, pending }: Props) {
  if (!offline && pending === 0) return null
  return (
    <Badge variant="secondary" role="status" className="font-normal">
      {offline ? <CloudOff aria-hidden /> : <RefreshCw aria-hidden />}
      {offline ? 'オフライン' : '送信中'}
      {pending > 0 && `・同期待ち ${pending}件`}
    </Badge>
  )
}
