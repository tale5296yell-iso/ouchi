import type * as React from 'react'

import { cn } from '@/kondate/lib/utils'

/* 空の状態。何が起きているかと、次にやることを1つだけ示す */
type Props = {
  emoji: string
  title: string
  description?: string
  action?: React.ReactNode
  className?: string
}

export function EmptyState({ emoji, title, description, action, className }: Props) {
  return (
    <div
      className={cn(
        'flex flex-col items-center gap-3 rounded-lg border border-dashed bg-card px-6 py-10 text-center',
        className,
      )}
    >
      <span aria-hidden className="text-4xl">
        {emoji}
      </span>
      <p className="font-heading text-lg font-bold">{title}</p>
      {description && <p className="max-w-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}
