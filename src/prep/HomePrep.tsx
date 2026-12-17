/** ホームの「明日の準備」：夕方（17時）以降だけ出す（requirements.md の 4.6） */
export function HomePrep({ onOpen, now = Date.now() }: { onOpen: () => void; now?: number }) {
  const hour = new Date(now + 9 * 3600 * 1000).getUTCHours()
  if (hour < 17) return null
  return (
    <section
      aria-labelledby="home-prep"
      className="flex flex-col gap-2 rounded-2xl bg-white p-4 shadow-sm"
    >
      <h2 id="home-prep" className="text-lg">
        明日の準備
      </h2>
      <p className="text-ink/70 text-sm">起床の目安・傘・ゴミ・車と、持ち物を確かめましょう。</p>
      <button
        type="button"
        onClick={onOpen}
        className="min-h-11 self-start rounded-xl bg-(--tab-strong) px-4 font-bold text-white"
      >
        明日の準備を見る
      </button>
    </section>
  )
}
