import { useId } from 'react'

import { type DayForecast, weatherText } from '@/prep/weather'
import { hhmm } from '@/schedule/date'
import { Card, Section, SectionAction } from '@/ui/ui'
import type { TonightState } from './useTonight'
import { iconOf, iconSrc, sceneOf } from './weatherScene'

const LIMIT = 3

export function HomeTonight({
  state,
  forecast,
  firstEvent,
  onOpen,
  nameOf,
}: {
  state: TonightState
  forecast?: DayForecast
  firstEvent?: string
  onOpen?: () => void
  nameOf: (id: string) => string
}) {
  const id = useId()
  const { status, items, pending, error, toggle, retry } = state
  const total = items.length
  if (status === 'idle' || (status === 'ok' && !total)) return null

  // チェックはすぐに反映する。最後の1件は保存が済むまで棒を満たさない。
  const checked = items.filter((item) => item.checked).length
  const done = pending !== null && checked === total ? total - 1 : checked
  const more = total - LIMIT
  // 保存が済んで全部そろったときだけ達成の帯を出す（保存中・失敗時は出さない）
  const complete = pending === null && !error && checked === total
  return (
    <Section
      id={id}
      title="明日の準備"
      action={
        onOpen && (
          <SectionAction onClick={onOpen} icon="more">
            {more > 0 ? `ほか ${more} 件` : 'すべて見る'}
          </SectionAction>
        )
      }
    >
      {status === 'checking' ? (
        <p role="status">確かめています</p>
      ) : status === 'error' ? (
        <Card padded>
          <p role="alert">持ち物を読み込めませんでした。</p>
          <button
            type="button"
            onClick={retry}
            className="mt-2 min-h-11 rounded-xl border border-input px-4 font-bold"
          >
            もう一度
          </button>
        </Card>
      ) : (
        <Card>
          <div className={`tonight-summary${complete ? ' is-complete' : ''}`}>
            {firstEvent && <p className="mb-2 wrap-anywhere font-semibold">明日 {firstEvent}</p>}
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              {forecast ? (
                <span className="flex min-w-0 items-center gap-1.5 text-sm">
                  <img
                    alt=""
                    className="size-7 shrink-0 object-contain"
                    src={iconSrc(iconOf(sceneOf(forecast.code, false)))}
                  />
                  <span>
                    <span className="sr-only">明日の予報 </span>
                    明日は{weatherText(forecast.code)}
                  </span>
                </span>
              ) : (
                <span className="font-semibold text-sm">持ち物</span>
              )}
              <span
                aria-live="polite"
                aria-atomic="true"
                className="font-bold text-home-strong text-sm tabular-nums"
              >
                {pending !== null && <span className="mr-2 font-normal">保存中</span>}
                <span className="sr-only">準備済み </span>
                <span key={done} className="tonight-count">
                  {done}
                </span>{' '}
                / {total} 件
              </span>
            </div>
            {complete && (
              <p className="tonight-ready" role="status">
                <span aria-hidden className="tonight-star">
                  ✦
                </span>{' '}
                ぜんぶそろいました
              </p>
            )}
            <progress
              className="tonight-progress"
              aria-label="持ち物の準備"
              value={done}
              max={total}
            />
          </div>
          <ul className="divide-y divide-border px-4">
            {items.slice(0, LIMIT).map((item) => (
              <li key={item.id}>
                <label className="flex min-h-[3.375rem] items-center gap-3 py-2">
                  <input
                    type="checkbox"
                    className="ui-check"
                    checked={item.checked}
                    aria-disabled={pending !== null}
                    onChange={() => {
                      if (pending === null) toggle(item.id)
                    }}
                  />
                  <span
                    className={`min-w-0 flex-1 ${item.checked ? 'text-muted-foreground line-through' : ''}`}
                  >
                    <span className="block text-sm text-ink/70 wrap-anywhere">
                      {item.allDay ? '終日' : hhmm(item.startAt)} {item.eventTitle}
                    </span>
                    {item.title}
                    {item.kind === 'submit' && (
                      <span className="ml-1.5 inline-block rounded-full bg-home/10 px-2 py-0.5 text-home-strong text-xs">
                        提出物
                      </span>
                    )}
                  </span>
                  {item.memberId && (
                    <span className="max-w-[34%] text-ink/70 text-sm">{nameOf(item.memberId)}</span>
                  )}
                </label>
              </li>
            ))}
          </ul>
          {error && (
            <p className="px-4 pb-3 text-todo-strong" role="alert">
              {error}
            </p>
          )}
        </Card>
      )}
    </Section>
  )
}
