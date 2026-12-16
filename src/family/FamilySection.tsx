import { useCallback, useEffect, useState } from 'react'

import type { Me } from '@/auth/useMe'
import { api } from '@/lib/api'
import { MEMBER_COLORS } from './colors'
import { MemberBadge, ProfileFields, type ProfileValue } from './ProfileFields'

type Member = {
  id: string
  role: 'admin' | 'adult' | 'child'
  displayName: string
  color: string
  shortLabel: string
  hasAccount: boolean
}
type Invitation = { id: string; email: string; role: string; expiresAt: number }

const ROLE: Record<Member['role'], string> = { admin: '管理者', adult: '大人', child: '子ども' }
const button = 'min-h-11 rounded-xl border border-ink/20 px-4 font-bold'
const primary =
  'min-h-11 rounded-xl bg-(--tab-strong) px-4 font-bold text-white disabled:opacity-60'

/** 暮らしのタブの「家族」：プロフィールの一覧と編集、管理者は子どもの追加と招待 */
export function FamilySection({ me, onChanged }: { me: Me; onChanged: () => void }) {
  const [members, setMembers] = useState<Member[] | null>(null)
  const [invites, setInvites] = useState<Invitation[]>([])
  const [editing, setEditing] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const isAdmin = me.member?.role === 'admin'

  const load = useCallback(async () => {
    try {
      const fam = await api<{ members: Member[] }>('/family')
      setMembers(fam.members)
      if (isAdmin)
        setInvites((await api<{ invitations: Invitation[] }>('/family/invitations')).invitations)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [isAdmin])

  useEffect(() => {
    void load()
  }, [load])

  if (!members) return <p className="text-ink/70">{error ?? '読み込んでいます…'}</p>

  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-lg">家族</h2>
      <ul className="flex flex-col gap-3">
        {members.map((m) => {
          const canEdit = m.id === me.member?.id || isAdmin
          return (
            <li key={m.id} className="flex flex-col gap-2">
              <div className="flex items-center gap-3">
                <MemberBadge color={m.color} shortLabel={m.shortLabel} />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="font-bold">{m.displayName}</span>
                  <span className="text-sm text-ink/70">
                    {ROLE[m.role]}
                    {!m.hasAccount && '・アカウントなし'}
                  </span>
                </div>
                {canEdit && editing !== m.id && (
                  <button type="button" className={button} onClick={() => setEditing(m.id)}>
                    直す
                  </button>
                )}
              </div>
              {editing === m.id && (
                <EditMember
                  member={m}
                  onDone={async (changed) => {
                    setEditing(null)
                    if (changed) {
                      await load()
                      onChanged()
                    }
                  }}
                />
              )}
            </li>
          )
        })}
      </ul>
      {isAdmin && <AddChild members={members} onAdded={load} />}
      {isAdmin && <Invite invites={invites} onChanged={load} />}
    </section>
  )
}

function EditMember({ member, onDone }: { member: Member; onDone: (changed: boolean) => void }) {
  const [value, setValue] = useState<ProfileValue>(member)
  const [error, setError] = useState<string | null>(null)
  return (
    <form
      className="flex flex-col gap-3 rounded-xl bg-(--tab-selected) p-3"
      onSubmit={async (e) => {
        e.preventDefault()
        try {
          await api(`/family/members/${member.id}`, { method: 'PATCH', body: value })
          onDone(true)
        } catch (err) {
          setError((err as Error).message)
        }
      }}
    >
      <ProfileFields value={value} onChange={setValue} idPrefix={`edit-${member.id}`} />
      {error && <p role="alert">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" className={primary}>
          保存
        </button>
        <button type="button" className={button} onClick={() => onDone(false)}>
          やめる
        </button>
      </div>
    </form>
  )
}

function AddChild({ members, onAdded }: { members: Member[]; onAdded: () => Promise<void> }) {
  const unused = MEMBER_COLORS.find((c) => !members.some((m) => m.color === c.value))
  const empty = { displayName: '', shortLabel: '', color: (unused ?? MEMBER_COLORS[0]).value }
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState<ProfileValue>(empty)
  const [error, setError] = useState<string | null>(null)

  if (!open) {
    return (
      <button type="button" className={`${button} self-start`} onClick={() => setOpen(true)}>
        子どもを足す
      </button>
    )
  }
  return (
    <form
      className="flex flex-col gap-3 rounded-xl bg-(--tab-selected) p-3"
      onSubmit={async (e) => {
        e.preventDefault()
        try {
          await api('/family/members', { method: 'POST', body: { ...value, role: 'child' } })
          setOpen(false)
          setValue(empty)
          await onAdded()
        } catch (err) {
          setError((err as Error).message)
        }
      }}
    >
      <p className="font-bold">子どものプロフィール</p>
      <ProfileFields value={value} onChange={setValue} idPrefix="child" />
      {error && <p role="alert">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" className={primary}>
          足す
        </button>
        <button type="button" className={button} onClick={() => setOpen(false)}>
          やめる
        </button>
      </div>
    </form>
  )
}

function Invite({ invites, onChanged }: { invites: Invitation[]; onChanged: () => Promise<void> }) {
  const [email, setEmail] = useState('')
  const [link, setLink] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  return (
    <div className="flex flex-col gap-3 border-t border-ink/10 pt-4">
      <h3 className="font-bold">招待する</h3>
      <p className="text-sm text-ink/70">
        相手の Google のメールアドレスを入れて、できたリンクを LINE
        などで送ります。リンクは7日間、1回だけ使えます。そのメールの Google
        アカウントでログインしたときだけ家族に入れます。
      </p>
      <form
        className="flex flex-col gap-2"
        onSubmit={async (e) => {
          e.preventDefault()
          setError(null)
          setCopied(false)
          try {
            const r = await api<{ url: string }>('/family/invitations', {
              method: 'POST',
              body: { email, role: 'adult' },
            })
            setLink(r.url)
            setEmail('')
            await onChanged()
          } catch (err) {
            setError((err as Error).message)
          }
        }}
      >
        <label className="flex flex-col gap-1">
          <span className="font-bold">相手のメールアドレス</span>
          <input
            type="email"
            inputMode="email"
            autoComplete="off"
            className="min-h-11 rounded-xl border border-ink/20 bg-white px-3"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <button type="submit" className={`${primary} self-start`}>
          招待のリンクを作る
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
      {link && (
        <div className="flex flex-col gap-2 rounded-xl bg-(--tab-selected) p-3">
          <p className="text-sm">このリンクは今だけ表示されます。</p>
          <p className="break-all font-mono text-sm">{link}</p>
          <div className="flex flex-wrap gap-2">
            {typeof navigator.share === 'function' && (
              <button
                type="button"
                className={primary}
                onClick={() =>
                  void navigator.share({ title: 'おうちへの招待', url: link }).catch(() => {})
                }
              >
                送る
              </button>
            )}
            <button
              type="button"
              className={button}
              onClick={async () => {
                await navigator.clipboard?.writeText(link)
                setCopied(true)
              }}
            >
              {copied ? 'コピーしました' : 'コピー'}
            </button>
          </div>
        </div>
      )}
      {invites.length > 0 && (
        <ul className="flex flex-col gap-2">
          {invites.map((i) => (
            <li key={i.id} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 break-all text-sm">
                {i.email}（{new Date(i.expiresAt * 1000).toLocaleDateString('ja-JP')} まで）
              </span>
              <button
                type="button"
                className={button}
                onClick={async () => {
                  await api(`/family/invitations/${i.id}`, { method: 'DELETE' }).catch(() => {})
                  await onChanged()
                }}
              >
                取り消す
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
