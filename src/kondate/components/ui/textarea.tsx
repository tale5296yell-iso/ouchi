import type * as React from 'react'

import { cn } from '@/kondate/lib/utils'

/* shadcn/ui の Textarea。文字 16px 以上、枠は input トークン */
function Textarea({ className, ...props }: React.ComponentProps<'textarea'>) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        'min-h-32 w-full min-w-0 rounded-md border border-input bg-card px-4 py-3 text-base text-foreground outline-none transition-[box-shadow] placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50 aria-invalid:border-destructive',
        className,
      )}
      {...props}
    />
  )
}

export { Textarea }
