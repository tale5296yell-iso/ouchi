import { useAiUsage } from '@/kondate/api'

/** 今月の AI の使用額（家族ごと）。仮公開・鍵が無いときは「使えません」と出す */
export function AiUsageSummary() {
  const usage = useAiUsage()
  if (!usage.data) return null
  const { monthYen, limitYen, enabled } = usage.data
  return (
    <div className="flex flex-col gap-2 rounded-lg border bg-card p-5">
      {enabled ? (
        <>
          <p>
            今月 <span className="font-bold tabular-nums">{Math.round(monthYen)}円</span>
            <span className="text-muted-foreground"> / 上限 {limitYen}円</span>
          </p>
          <p className="text-sm text-muted-foreground">
            上限に達すると、その月は AI を使わない簡易な読み取りに切り替わります。
          </p>
        </>
      ) : (
        <p className="text-muted-foreground">
          ここでは AI を使いません（仮公開、または AI
          の鍵がまだ入っていないため）。レシピの取り込みと「AI に頼む」は、AI
          を使わない簡易な方法で動きます。
        </p>
      )}
    </div>
  )
}
