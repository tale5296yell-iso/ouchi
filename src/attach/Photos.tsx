import { useCallback, useEffect, useRef, useState } from 'react'

import { api } from '@/lib/api'
import { prepareImage } from './image'

/*
 * 写真の欄（4-0 の共通の部品。Todo の写真〈4-7〉と日用品の商品の写真〈5-1〉で使う）。
 * 見える範囲・変えられる人はサーバーが親に合わせて決める（canEdit もサーバーの答え）。
 * 画像は API から読み、端末の控え（ブラウザーのキャッシュ）に残さない。
 */
type Attachment = { id: string; hasThumb: boolean }

async function upload(parentType: string, parentId: string, picked: File) {
  const { file, thumb } = await prepareImage(picked)
  const form = new FormData()
  form.append('file', file)
  form.append('thumb', thumb)
  const res = await fetch(`/api/attachments?parentType=${parentType}&parentId=${parentId}`, {
    method: 'POST',
    credentials: 'same-origin',
    body: form,
  }).catch(() => null)
  if (!res) throw new Error('サーバーにつながりませんでした')
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } }
    throw new Error(data.error?.message ?? '写真を保存できませんでした')
  }
}

export function Photos({
  parentType,
  parentId,
}: {
  parentType: 'todo' | 'item'
  parentId: string
}) {
  const [list, setList] = useState<Attachment[] | null>(null)
  const [canEdit, setCanEdit] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    try {
      const r = await api<{ attachments: Attachment[]; canEdit: boolean }>(
        `/attachments?parentType=${parentType}&parentId=${parentId}`,
      )
      setList(r.attachments)
      setCanEdit(r.canEdit)
    } catch (e) {
      setMessage((e as Error).message)
    }
  }, [parentType, parentId])
  useEffect(() => {
    void load()
  }, [load])

  const run = async (f: () => Promise<unknown>) => {
    setBusy(true)
    setMessage(null)
    try {
      await f()
      await load()
    } catch (e) {
      setMessage((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-label="写真" className="flex flex-col gap-2">
      <h3 className="font-bold">写真</h3>
      {list && list.length === 0 && <p className="text-ink/70 text-sm">写真はありません。</p>}
      {list && list.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {list.map((a) => (
            <li key={a.id} className="flex flex-col items-start gap-1">
              <button
                type="button"
                onClick={() => setOpen(open === a.id ? null : a.id)}
                aria-label="写真を大きく見る"
                className="overflow-hidden rounded-xl border border-ink/10"
              >
                <img
                  src={`/api/attachments/${a.id}/file${a.hasThumb ? '?thumb=1' : ''}`}
                  alt="添付の写真"
                  className="size-20 object-cover"
                />
              </button>
              {canEdit && (
                <button
                  type="button"
                  disabled={busy}
                  className="min-h-11 px-1 text-ink/70 text-sm"
                  onClick={() =>
                    window.confirm('この写真を消しますか？') &&
                    run(() => api(`/attachments/${a.id}`, { method: 'DELETE' }))
                  }
                >
                  消す
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {open && (
        <img
          src={`/api/attachments/${open}/file`}
          alt="添付の写真（大きく）"
          className="w-full rounded-xl"
        />
      )}
      {canEdit && (
        <>
          <input
            ref={input}
            type="file"
            accept="image/*"
            className="sr-only"
            aria-label="写真を選ぶ"
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) void run(() => upload(parentType, parentId, f))
            }}
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => input.current?.click()}
            className="min-h-11 self-start rounded-xl border border-ink/20 px-4 font-bold disabled:opacity-50"
          >
            {busy ? '送っています…' : '写真を足す'}
          </button>
          <p className="text-ink/70 text-xs">
            写真は小さくし、撮った場所などの情報を消してから送ります。
          </p>
        </>
      )}
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
    </section>
  )
}
