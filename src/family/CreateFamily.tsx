import { useState } from 'react'

import type { Me } from '@/auth/useMe'
import { api } from '@/lib/api'
import { MEMBER_COLORS } from './colors'
import { ProfileFields, type ProfileValue } from './ProfileFields'

/** 家族を作る（管理者のメールの人が、最初に1回だけ） */
export function CreateFamily({ me, onDone }: { me: Me; onDone: () => void }) {
  const [name, setName] = useState('')
  const [profile, setProfile] = useState<ProfileValue>({
    displayName: me.user.displayName,
    shortLabel: [...me.user.displayName][0] ?? '',
    color: MEMBER_COLORS[0].value,
  })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        setError(null)
        try {
          await api('/family', { method: 'POST', body: { name, ...profile } })
          onDone()
        } catch (err) {
          setError((err as Error).message)
        } finally {
          setBusy(false)
        }
      }}
    >
      <h2 className="text-lg">家族を作る</h2>
      <label className="flex flex-col gap-1">
        <span className="font-bold">家族の名前</span>
        <input
          className="min-h-11 rounded-xl border border-ink/20 bg-white px-3"
          placeholder="例：いその家"
          value={name}
          maxLength={30}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <p className="font-bold">あなたのプロフィール</p>
      <ProfileFields value={profile} onChange={setProfile} idPrefix="create" />
      {error && <p role="alert">{error}</p>}
      <button
        type="submit"
        disabled={busy}
        className="min-h-12 rounded-xl bg-home-strong px-4 font-bold text-white disabled:opacity-60"
      >
        作る
      </button>
    </form>
  )
}
