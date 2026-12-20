import { TriangleAlert } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'

import { MEMBER_COLORS } from '@/family/colors'
import { ProfileFields, type ProfileValue } from '@/family/ProfileFields'
import { api } from '@/lib/api'

/*
 * ログインしていないときの画面（2026-12-16 いその変更で、ID とパスワードのログイン）
 * - /join?invite=… ：招待を受けて、自分の ID とパスワードを決める
 * - 家族がまだ無い：最初の家族と管理者を作る
 * - それ以外：ログイン
 */
export function SignedOutScreen({ onSignedIn }: { onSignedIn: () => void }) {
  const invite =
    window.location.pathname === '/join'
      ? new URLSearchParams(window.location.search).get('invite')
      : null
  const [setupNeeded, setSetupNeeded] = useState<boolean | null>(null)

  useEffect(() => {
    if (invite) return
    api<{ setupNeeded: boolean }>('/auth/status')
      .then((r) => setSetupNeeded(r.setupNeeded))
      .catch(() => setSetupNeeded(false))
  }, [invite])

  const done = () => {
    // 招待の合言葉は残さない。通常のログインで、ホームに届いた車の通知だけは本人確認に引き継ぐ。
    const { pathname, hash } = window.location
    const carNotice =
      !invite &&
      !setupNeeded &&
      pathname === '/' &&
      /^#car-end=[\w-]+&until=\d+(?:&action=(?:return|extend))?$/.test(hash)
    window.history.replaceState(null, '', carNotice ? `/${hash}` : '/')
    onSignedIn()
  }

  if (invite) return <JoinForm token={invite} onDone={done} />
  if (setupNeeded === null) return <Frame>{null}</Frame>
  return setupNeeded ? <SetupForm onDone={done} /> : <LoginForm onDone={done} />
}

function Frame({ children, lead }: { children: ReactNode; lead?: string }) {
  return (
    <main
      data-tab="home"
      className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 px-6 py-[calc(2rem+env(safe-area-inset-top))]"
    >
      <h1 className="text-3xl text-home-strong">おうち</h1>
      {lead && <p>{lead}</p>}
      {children}
    </main>
  )
}

const input = 'min-h-11 rounded-xl border border-input bg-card px-3'
const submit =
  'flex min-h-12 items-center justify-center rounded-xl bg-home-strong px-4 font-bold text-on-strong disabled:opacity-60'

function AccountFields({
  loginId,
  password,
  onChange,
  isNew,
}: {
  loginId: string
  password: string
  onChange: (v: { loginId: string; password: string }) => void
  isNew: boolean
}) {
  const [show, setShow] = useState(false)
  return (
    <>
      <label className="flex flex-col gap-1">
        <span className="font-bold">ログイン ID</span>
        <input
          className={input}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          value={loginId}
          onChange={(e) => onChange({ loginId: e.target.value, password })}
        />
      </label>
      {isNew && <p className="-mt-3 text-sm text-ink/70">英小文字・数字で 3〜32 文字（例：iso）</p>}
      <label className="flex flex-col gap-1">
        <span className="font-bold">パスワード</span>
        <input
          className={input}
          type={show ? 'text' : 'password'}
          autoComplete={isNew ? 'new-password' : 'current-password'}
          value={password}
          onChange={(e) => onChange({ loginId, password: e.target.value })}
        />
      </label>
      {isNew && <p className="-mt-3 text-sm text-ink/70">8 文字以上</p>}
      <label className="flex min-h-11 items-center gap-2 self-start">
        <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />
        パスワードを表示する
      </label>
    </>
  )
}

/** 送信の状態と、失敗の文 */
function useSubmit(run: () => Promise<void>) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await run()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, onSubmit }
}

function LoginForm({ onDone }: { onDone: () => void }) {
  const [acc, setAcc] = useState({ loginId: '', password: '' })
  const { busy, error, onSubmit } = useSubmit(async () => {
    await api('/auth/login', { method: 'POST', body: acc })
    onDone()
  })
  return (
    <Frame lead="家族の予定・車・Todo をまとめて扱うアプリです。">
      <form className="flex flex-col gap-4" onSubmit={onSubmit}>
        <AccountFields {...acc} onChange={setAcc} isNew={false} />
        {error && (
          <p
            role="alert"
            className="rounded-xl border border-destructive bg-destructive-soft p-3 text-destructive"
          >
            <TriangleAlert aria-hidden className="mr-1 inline size-4 align-text-bottom" />
            {error}
          </p>
        )}
        <button type="submit" disabled={busy} className={submit}>
          ログイン
        </button>
      </form>
      <p className="text-sm text-ink/70">
        はじめての人は、家族から届いた招待のリンクを開いてください。
      </p>
    </Frame>
  )
}

const firstProfile = (): ProfileValue => ({
  displayName: '',
  shortLabel: '',
  color: MEMBER_COLORS[0].value,
})

function SetupForm({ onDone }: { onDone: () => void }) {
  const [familyName, setFamilyName] = useState('')
  const [acc, setAcc] = useState({ loginId: '', password: '' })
  const [profile, setProfile] = useState<ProfileValue>(firstProfile)
  const { busy, error, onSubmit } = useSubmit(async () => {
    await api('/auth/setup', { method: 'POST', body: { familyName, ...acc, ...profile } })
    onDone()
  })
  return (
    <Frame lead="はじめに、家族と、あなた（管理者）のアカウントを作ります。">
      <form className="flex flex-col gap-4" onSubmit={onSubmit}>
        <label className="flex flex-col gap-1">
          <span className="font-bold">家族の名前</span>
          <input
            className={input}
            placeholder="例：いその家"
            maxLength={30}
            value={familyName}
            onChange={(e) => setFamilyName(e.target.value)}
          />
        </label>
        <AccountFields {...acc} onChange={setAcc} isNew />
        <ProfileFields value={profile} onChange={setProfile} idPrefix="setup" />
        {error && <p role="alert">{error}</p>}
        <button type="submit" disabled={busy} className={submit}>
          作る
        </button>
      </form>
    </Frame>
  )
}

function JoinForm({ token, onDone }: { token: string; onDone: () => void }) {
  const [familyName, setFamilyName] = useState<string | null>(null)
  const [invalid, setInvalid] = useState(false)
  const [acc, setAcc] = useState({ loginId: '', password: '' })
  const [profile, setProfile] = useState<ProfileValue>(() => ({
    ...firstProfile(),
    color: MEMBER_COLORS[1].value,
  }))

  useEffect(() => {
    api<{ familyName: string }>(`/auth/invite?token=${encodeURIComponent(token)}`)
      .then((r) => setFamilyName(r.familyName))
      .catch(() => setInvalid(true))
  }, [token])

  const { busy, error, onSubmit } = useSubmit(async () => {
    await api('/auth/join', { method: 'POST', body: { token, ...acc, ...profile } })
    onDone()
  })

  if (invalid) {
    return (
      <Frame>
        <p role="alert">
          この招待のリンクは、使用済みか期限切れです。家族に新しいリンクを頼んでください。
        </p>
      </Frame>
    )
  }
  if (familyName === null) return <Frame>{null}</Frame>
  return (
    <Frame lead={`「${familyName}」に招待されています。ログイン ID とパスワードを決めてください。`}>
      <form className="flex flex-col gap-4" onSubmit={onSubmit}>
        <AccountFields {...acc} onChange={setAcc} isNew />
        <ProfileFields value={profile} onChange={setProfile} idPrefix="join" />
        {error && <p role="alert">{error}</p>}
        <button type="submit" disabled={busy} className={submit}>
          家族に入る
        </button>
      </form>
    </Frame>
  )
}
