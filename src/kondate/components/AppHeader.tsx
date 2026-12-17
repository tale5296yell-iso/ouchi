/*
 * こんだての画面の見出し（旧 kondate-ui の AppHeader から、同期の状態・AI・設定のボタンを外した物。
 * それらは K-3・K-4 で戻す）。おうちのヘッダーの下に出るので、上の余白は取らない。
 */
export function AppHeader({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <header className="flex items-center gap-2 pb-2">
      <div className="min-w-0 flex-1">
        {subtitle && <p className="text-sm text-muted-foreground">{subtitle}</p>}
        <h2 className="line-clamp-2 text-2xl font-bold break-words">{title}</h2>
      </div>
    </header>
  )
}
