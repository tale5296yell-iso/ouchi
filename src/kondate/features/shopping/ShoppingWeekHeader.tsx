import { ArrowRight, CalendarDays, ChevronRight } from 'lucide-react'
import { useState } from 'react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/kondate/components/ui/alert-dialog'
import { Progress } from '@/kondate/components/ui/progress'
import { showUndoToast } from '@/kondate/components/ui/sonner'
import { addDays, dayParts } from '@/kondate/lib/date'
import { readJson, writeJson } from '@/kondate/lib/storage'
import bag from './shopping-bag.svg'

const SKIP_KEY = 'kondate:shopping-skip'

function label(date: string) {
  const d = dayParts(date)
  return `${d.month}/${d.day}（${d.weekday}）`
}

type Props = {
  current: boolean
  monday: string
  onCurrent: (current: boolean) => void
  remaining: number | null
  total: number
  checked: number
  complete: boolean
}

export function ShoppingWeekHeader({
  current,
  monday,
  onCurrent,
  remaining,
  total,
  checked,
  complete,
}: Props) {
  // 見送るのは自分の端末での案内だけ。家族に送る購入の印には触れない。
  const [skipped, setSkipped] = useState(() => readJson<string>(SKIP_KEY) === monday)
  const [confirming, setConfirming] = useState(false)
  const offer = remaining !== null && remaining > 0
  const showCard = current || (offer && !skipped)
  function switchWeek(toCurrent: boolean, skip = false) {
    writeJson(SKIP_KEY, skip ? monday : null)
    setSkipped(skip)
    onCurrent(toCurrent)
  }

  const name = current ? '今週分' : '来週用'
  const left = total - checked
  const progress = total > 0 && (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-sm">
        <span className={current ? 'font-bold text-home-strong' : 'font-bold text-kondate-strong'}>
          {left > 0 ? `あと${left}品` : complete ? '全部そろいました' : '表示中の品は購入済み'}
        </span>
        <span className="text-muted-foreground tabular-nums">
          購入済み　<b className="text-foreground text-lg">{checked}</b> / {total}品
        </span>
      </div>
      <Progress
        value={Math.round((checked / total) * 100)}
        aria-label={`${name}の買い物の進み具合 ${checked} / ${total} 品`}
        className={
          current ? 'h-2 bg-home/15 [&>div]:bg-home-strong' : 'h-2 [&>div]:bg-kondate-strong'
        }
      />
    </div>
  )
  return (
    <>
      {showCard ? (
        <section
          aria-label="今週の買い物"
          className="flex flex-col gap-2 rounded-[1.25rem] border border-home/30 bg-linear-to-br from-home/15 to-home/5 p-3 shadow-sm"
        >
          <div className="flex items-center gap-2">
            <img
              alt=""
              aria-hidden
              className="w-[21%] max-w-20 shrink-0 drop-shadow-sm"
              width="76"
              height="84"
              src={bag}
            />
            <div className="min-w-0 flex-1">
              <h3 className="text-base">
                今週の買い物
                {!current && (
                  <>
                    、あと<span className="text-home-strong text-xl">{remaining}</span>品
                  </>
                )}
              </h3>
              <p className="mb-1 text-muted-foreground text-xs">
                {current ? '今日から ' : label(monday) + ' 〜 '}
                {label(addDays(monday, 6))}
                {current && 'まで'}
              </p>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <button
                  type="button"
                  className="inline-flex min-h-11 items-center gap-0.5 rounded-full bg-home-strong px-3 font-bold text-on-strong text-sm max-[360px]:px-2"
                  onClick={() => switchWeek(!current)}
                >
                  {current ? (
                    <>
                      来週用に戻る
                      <ArrowRight aria-hidden className="size-4" />
                    </>
                  ) : (
                    <>
                      今週分を見る
                      <ChevronRight aria-hidden className="size-4" />
                    </>
                  )}
                </button>
                {offer && (
                  <button
                    type="button"
                    className="min-h-11 text-muted-foreground text-sm"
                    onClick={() => setConfirming(true)}
                  >
                    今週は見送る
                  </button>
                )}
              </div>
            </div>
          </div>
          {current && progress}
        </section>
      ) : (
        <button
          type="button"
          className="inline-flex min-h-11 items-center self-end font-bold text-home-strong text-sm"
          onClick={() => switchWeek(true)}
        >
          {skipped ? '今週分を再表示' : '今週分を見る'}
          <ChevronRight aria-hidden className="size-4" />
        </button>
      )}
      {!current && (
        <section className="ui-card flex flex-col gap-2 px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <h3 className="flex items-center gap-2 text-kondate-strong">
              <CalendarDays aria-hidden className="size-5" />
              来週用
            </h3>
            <p className="text-muted-foreground text-sm">
              {label(addDays(monday, 7))} 〜 {label(addDays(monday, 13))}
            </p>
          </div>
          {progress}
        </section>
      )}
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogTitle>今週の買い物を見送りますか？</AlertDialogTitle>
          <AlertDialogDescription>
            この端末で今週の案内を閉じます。購入チェックや毎週の登録はそのままで、手動追加の品も残ります。家族の画面には影響しません。「今週分を再表示」で戻せます。
          </AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel>やめる</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                switchWeek(false, true)
                showUndoToast('今週分を見送りました', () => switchWeek(current))
              }}
            >
              今週は見送る
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
