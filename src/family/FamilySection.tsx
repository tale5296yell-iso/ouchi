import { useCallback, useEffect, useState } from 'react'

import type { Me } from '@/auth/useMe'
import { MemberAvatar } from '@/home/MemberAvatar'
import { ApiError, api } from '@/lib/api'
import { AvatarPicker } from './AvatarPicker'
import { MEMBER_COLORS } from './colors'
import { ProfileFields, type ProfileValue } from './ProfileFields'

type Member = ProfileValue & {
  id: string
  role: 'admin' | 'adult' | 'child'
  hasAccount: boolean
}
type Invitation = { id: string; role: string; expiresAt: number }

const ROLE: Record<Member['role'], string> = { admin: '管理者', adult: '大人', child: '子ども' }
const button = 'min-h-11 rounded-xl border border-input px-4 font-bold'
const primary =
  'min-h-11 rounded-xl bg-(--tab-strong) px-4 font-bold text-on-strong disabled:opacity-60'

/** 暮らしのタブの「家族」：プロフィールの一覧と編集、管理者は子どもの追加と招待 */
export function FamilySection({ me, onChanged }: { me: Me; onChanged: () => void }) {
  const [members, setMembers] = useState<Member[] | null>(null)
  const [invites, setInvites] = useState<Invitation[]>([])
  const [editing, setEditing] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const isAdmin = me.member?.role === 'admin'

  const load = useCallback(async () => {
    try {
      setError(null)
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
      {error && <p role="alert">{error}</p>}
      <ul className="flex flex-col gap-3">
        {members.map((m) => {
          const canEdit = m.id === me.member?.id || isAdmin
          return (
            <li key={m.id} className="flex flex-col gap-2">
              <div className="flex items-center gap-3">
                <MemberAvatar member={m} size="choice" />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="wrap-anywhere font-bold">{m.displayName}</span>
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
                <MemberForm
                  member={m}
                  members={members}
                  reload={load}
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
      {isAdmin &&
        (editing === 'new' ? (
          <MemberForm
            members={members}
            reload={load}
            onDone={async (changed) => {
              setEditing(null)
              if (changed) await load()
            }}
          />
        ) : (
          <button
            type="button"
            className={`${button} self-start`}
            onClick={() => setEditing('new')}
          >
            子どもを足す
          </button>
        ))}
      {isAdmin && <Invite invites={invites} onChanged={load} />}
    </section>
  )
}

function MemberForm({
  member,
  members,
  reload,
  onDone,
}: {
  member?: Member
  members: Member[]
  reload: () => Promise<void>
  onDone: (changed: boolean) => void
}) {
  const [value, setValue] = useState<ProfileValue>(() => {
    if (member) {
      const { displayName, shortLabel, color, avatarKey } = member
      return { displayName, shortLabel, color, avatarKey }
    }
    const unused = MEMBER_COLORS.find((c) => !members.some((m) => m.color === c.value))
    return { displayName: '', shortLabel: '', color: (unused ?? MEMBER_COLORS[0]).value }
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        if (saving) return
        setSaving(true)
        setError(null)
        try {
          // 絵を選んだときは1文字を重ねて入力させない。既存の略字は残す。
          const body = { ...value }
          if (body.avatarKey) {
            const text = body.shortLabel.trim() || body.displayName.trim()
            body.shortLabel =
              typeof Intl.Segmenter === 'function'
                ? (new Intl.Segmenter('ja').segment(text).containing(0)?.segment ?? '')
                : (Array.from(text)[0] ?? '')
          }
          if (member) {
            if (member.avatarKey === body.avatarKey) delete body.avatarKey
            await api(`/family/members/${member.id}`, { method: 'PATCH', body })
          } else await api('/family/members', { method: 'POST', body: { ...body, role: 'child' } })
          onDone(true)
        } catch (err) {
          if (err instanceof ApiError && err.status === 409) {
            await reload()
            setValue((v) => ({ ...v, avatarKey: member?.avatarKey ?? null }))
          }
          setError((err as Error).message)
          setSaving(false)
        }
      }}
    >
      <fieldset
        disabled={saving}
        className="flex min-w-0 flex-col gap-3 rounded-2xl bg-(--tab-selected) p-3"
      >
        {!member && <p className="font-bold">子どものプロフィール</p>}
        <AvatarPicker
          value={value}
          others={members.filter((m) => m.id !== member?.id)}
          onSelect={(avatarKey) => {
            setValue({ ...value, avatarKey })
            setError(null)
          }}
        />
        <ProfileFields
          value={value}
          onChange={setValue}
          idPrefix={member ? `edit-${member.id}` : 'child'}
        />
        {error && <p role="alert">{error}</p>}
        <div className="flex gap-2">
          <button type="submit" className={primary}>
            {member ? '保存' : '足す'}
          </button>
          <button type="button" className={button} onClick={() => onDone(false)}>
            やめる
          </button>
        </div>
      </fieldset>
    </form>
  )
}

function Invite({ invites, onChanged }: { invites: Invitation[]; onChanged: () => Promise<void> }) {
  const [link, setLink] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  return (
    <div className="flex flex-col gap-3 border-t border-ink/10 pt-4">
      <h3 className="font-bold">招待する</h3>
      <p className="text-sm text-ink/70">
        できたリンクを LINE
        などで本人にだけ送ります。リンクは7日間、1回だけ使えます。開いた人が自分の ID
        とパスワードを決めて、家族に入ります。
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
              body: { role: 'adult' },
            })
            setLink(r.url)
            await onChanged()
          } catch (err) {
            setError((err as Error).message)
          }
        }}
      >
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
                まだ使われていない招待（{new Date(i.expiresAt * 1000).toLocaleDateString('ja-JP')}{' '}
                まで）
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
