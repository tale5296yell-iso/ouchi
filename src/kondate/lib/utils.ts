import { type ClassValue, clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'

/** Tailwind のクラスを条件付きで結合し、競合するクラスは後勝ちにする（shadcn/ui 標準） */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
