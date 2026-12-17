import type { UseQueryResult } from '@tanstack/react-query'
import { RotateCw, WifiOff } from 'lucide-react'
import type * as React from 'react'

import { Button } from '@/kondate/components/ui/button'
import { Skeleton } from '@/kondate/components/ui/skeleton'

/*
 * 「読み込み中・エラー・空」を画面ごとに作り込まないための共通部品。
 * データがあれば children(data) を描く。
 */
type Props<T> = {
  query: UseQueryResult<T>
  children: (data: T) => React.ReactNode
  /** 読み込み中に出す形（画面ごとに中身の形に近いスケルトンを渡す） */
  loading?: React.ReactNode
  /** データが空かどうか。空なら empty を出す */
  isEmpty?: (data: T) => boolean
  empty?: React.ReactNode
}

export function QueryBoundary<T>({ query, children, loading, isEmpty, empty }: Props<T>) {
  if (query.isPending) {
    return (
      <div aria-busy="true" aria-live="polite">
        <span className="sr-only">読み込み中</span>
        {loading ?? <DefaultSkeleton />}
      </div>
    )
  }

  if (query.isError) {
    return (
      <div
        role="alert"
        className="flex flex-col items-center gap-3 rounded-lg border bg-card px-6 py-10 text-center"
      >
        <WifiOff aria-hidden className="size-8 text-muted-foreground" />
        <p className="font-heading text-lg font-bold">読み込めませんでした</p>
        <p className="text-muted-foreground">{query.error.message}</p>
        <Button variant="outline" onClick={() => query.refetch()} disabled={query.isFetching}>
          <RotateCw aria-hidden />
          もう一度読み込む
        </Button>
      </div>
    )
  }

  if (isEmpty?.(query.data) && empty) return <>{empty}</>
  return <>{children(query.data)}</>
}

function DefaultSkeleton() {
  return (
    <div className="flex flex-col gap-3">
      <Skeleton className="h-28" />
      <Skeleton className="h-28" />
    </div>
  )
}
