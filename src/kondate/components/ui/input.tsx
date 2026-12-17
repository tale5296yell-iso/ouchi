import type * as React from 'react'

import { cn } from '@/kondate/lib/utils'

/* shadcn/ui の Input。高さ 48px、文字 16px 以上（iOS の自動ズーム防止）、枠は input トークン */
function Input({ className, type, ...props }: React.ComponentProps<'input'>) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        'h-12 w-full min-w-0 rounded-md border border-input bg-card px-4 text-base text-foreground outline-none transition-[box-shadow] placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50 aria-invalid:border-destructive',
        className,
      )}
      {...props}
    />
  )
}

export { Input }
