const MESSAGES: Record<string, string> = {
  not_invited:
    'このアカウントは、まだ家族に招待されていません。招待のリンクを開いてから、ログインしてください。',
  invite_mismatch:
    '招待の宛先と違う Google アカウントでログインしました。招待のリンクをもう一度開き、招待されたメールアドレスのアカウントを選んでください。',
  invite_invalid:
    'この招待のリンクは、使用済みか期限切れです。家族に新しいリンクを頼んでください。',
  cancelled: 'ログインを取りやめました。',
  google: 'Google のログインがうまくいきませんでした。もう一度お試しください。',
  state: 'ログインの途中で時間がたちました。もう一度お試しください。',
  handoff: 'ログインの途中で時間がたちました。もう一度お試しください。',
}

/** ログインの画面。ボタンはふつうのリンクで、/api/auth/login から Google へ移る */
export function LoginScreen({ error }: { error: string | null }) {
  return (
    <main
      data-tab="home"
      className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 px-6 py-[calc(2rem+env(safe-area-inset-top))]"
    >
      <h1 className="text-3xl text-home-strong">おうち</h1>
      <p>家族の予定・車・Todo をまとめて扱うアプリです。</p>
      {error && (
        <p role="alert" className="rounded-xl border border-todo-strong/40 bg-white p-3">
          {MESSAGES[error] ?? MESSAGES.google}
        </p>
      )}
      <a
        href="/api/auth/login"
        className="flex min-h-12 items-center justify-center rounded-xl bg-home-strong px-4 font-bold text-white"
      >
        Google でログイン
      </a>
      <p className="text-sm text-ink/70">
        Google からは、名前とメールアドレスだけを受け取ります。招待された家族だけが使えます。
      </p>
    </main>
  )
}
