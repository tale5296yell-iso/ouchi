import { ChevronRight, Plus } from 'lucide-react'
import type { ButtonHTMLAttributes, ReactNode } from 'react'

/*
 * 見た目の共通の部品（段階U の U-1）。docs/design/README.md の意匠方針と index.html の見本に合わせる。
 * - カード：白、細い枠、やわらかい影、角丸 18px
 * - 見出し：カードの外に、Zen Maru Gothic で。右に「＋ 追加」などの操作
 * - 行：最小 54px、区切り線は左右を 16px 空ける
 * - ボタン：44px 以上のタップ領域。主はタブの強調色、控えめはタブの色を薄く
 * 色はタブごとの変数（--tab-strong・--tab-selected。index.css）を使うので、どのタブでも同じ部品で済む。
 */

const cx = (...xs: (string | false | null | undefined)[]) => xs.filter(Boolean).join(' ')

/** カード。padded で中に余白、無ければ行（Row）を並べる */
export function Card({
  children,
  padded = false,
  className,
  as: Tag = 'div',
  ...rest
}: {
  children: ReactNode
  padded?: boolean
  className?: string
  as?: 'div' | 'section' | 'ul'
} & Record<`aria-${string}`, string | undefined>) {
  return (
    <Tag className={cx('ui-card', padded && 'p-4', className)} {...rest}>
      {children}
    </Tag>
  )
}

/** カードの外の見出しと、右の操作 */
export function Section({
  title,
  action,
  children,
  id,
}: {
  title: ReactNode
  action?: ReactNode
  children: ReactNode
  id?: string
}) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2.5">
      <div className="flex min-h-11 items-center justify-between gap-2 px-0.5">
        <h2 id={id} className="text-[1.1875rem] leading-snug tracking-wide">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  )
}

/** 見出しの右の小さな操作（「＋ 追加」「すべて ›」） */
export function SectionAction({
  children,
  onClick,
  icon = 'none',
}: {
  children: ReactNode
  onClick: () => void
  icon?: 'add' | 'more' | 'none'
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex min-h-11 items-center gap-1 px-1 font-semibold text-(--tab-strong) text-sm"
    >
      {icon === 'add' && <Plus aria-hidden className="size-4" strokeWidth={2.4} />}
      {children}
      {icon === 'more' && <ChevronRight aria-hidden className="size-4" />}
    </button>
  )
}

/** カードの中の1行。右に補足（だれの・件数など） */
export function Row({
  children,
  aside,
  onClick,
  className,
}: {
  children: ReactNode
  aside?: ReactNode
  onClick?: () => void
  className?: string
}) {
  const body = (
    <>
      <div className="min-w-0 flex-1">{children}</div>
      {aside !== undefined && <div className="shrink-0 text-muted-foreground text-sm">{aside}</div>}
      {onClick && <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />}
    </>
  )
  const base = cx(
    'ui-row flex min-h-[3.375rem] w-full items-center gap-3 py-3 text-left',
    className,
  )
  return onClick ? (
    <button type="button" onClick={onClick} className={base}>
      {body}
    </button>
  ) : (
    <div className={base}>{body}</div>
  )
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'soft' | 'plain'
  block?: boolean
}

/** ボタン。primary：強調色、soft：タブの色を薄く、plain：枠だけ */
export function Button({ variant = 'primary', block, className, type, ...rest }: ButtonProps) {
  return (
    <button
      type={type ?? 'button'}
      className={cx(
        'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-[0.9375rem] px-5 font-semibold transition disabled:opacity-45',
        variant === 'primary' && 'bg-(--tab-strong) text-on-strong shadow-sm active:brightness-95',
        variant === 'soft' && 'bg-(--tab-selected) text-(--tab-strong) active:brightness-95',
        variant === 'plain' && 'border border-input bg-card',
        block ? 'w-full' : 'self-start',
        className,
      )}
      {...rest}
    />
  )
}

/** 小さな補足の文字 */
export function Note({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cx('text-muted-foreground text-sm', className)}>{children}</p>
}
