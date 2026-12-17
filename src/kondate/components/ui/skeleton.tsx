import type * as React from 'react'

import { cn } from '@/kondate/lib/utils'

/* shadcn/ui の Skeleton（読み込み中の置き場所） */
function Skeleton({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="skeleton"
      className={cn('animate-pulse rounded-md bg-muted', className)}
      {...props}
    />
  )
}

export { Skeleton }
