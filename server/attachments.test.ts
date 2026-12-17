import { purgeAttachments } from './attachments/routes'
import { app } from './index'
import { APP, api, invite, join, setup, setupFamily, type TestEnv } from './test/login'

/* 非公開のファイル（写真）と Todo の写真（server/attachments/。段階4の 4-0・4-7） */

/** R2 の代わり（メモリ） */
function fakeBucket() {
  const store = new Map<string, Uint8Array>()
  const bucket = {
    put: async (key: string, v: ArrayBuffer) => {
      store.set(key, new Uint8Array(v))
    },
    get: async (key: string) => {
      const v = store.get(key)
      return v ? { body: new Blob([v]).stream() } : null
    },
    delete: async (keys: string | string[]) => {
      for (const k of Array.isArray(keys) ? keys : [keys]) store.delete(k)
    },
  } as unknown as R2Bucket
  return { bucket, store }
}

async function family() {
  const s = setup()
  const { bucket, store } = fakeBucket()
  const env = { ...s.env, PRIVATE_ASSETS: bucket }
  const admin = await setupFamily(env)
  const token = await invite(env, admin)
  const { cookie: spouse } = await join(env, token)
  return { ...s, env, admin, spouse, store }
}

async function todo(env: TestEnv, cookie: string, kind: string) {
  const res = await api(env, cookie, '/todos', 'POST', { kind, title: '写真つき' })
  expect(res.status).toBe(201)
  return ((await res.json()) as { todo: { id: string; version: number } }).todo
}

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])

function upload(
  env: TestEnv,
  cookie: string,
  todoId: string,
  file: File = new File([JPEG], 'a.jpg', { type: 'image/jpeg' }),
  thumb?: File,
) {
  const form = new FormData()
  form.append('file', file)
  if (thumb) form.append('thumb', thumb)
  return app.request(
    `${APP}/api/attachments?parentType=todo&parentId=${todoId}`,
    { method: 'POST', headers: { cookie, origin: APP }, body: form },
    env,
  )
}

const list = async (env: TestEnv, cookie: string, todoId: string) =>
  api(env, cookie, `/attachments?parentType=todo&parentId=${todoId}`)

describe('Todo の写真', () => {
  it('家族共通の Todo の写真は家族が見られ、中身は R2 から非公開で返す', async () => {
    const { env, admin, spouse, store } = await family()
    const t = await todo(env, admin, 'shared')
    const thumb = new File([JPEG.slice(0, 4)], 't.jpg', { type: 'image/jpeg' })
    const up = await upload(env, admin, t.id, undefined, thumb)
    expect(up.status).toBe(201)
    const { id } = (await up.json()) as { id: string }
    expect(store.size).toBe(2)
    // キーは推測されにくい（家族の ID と長いランダムな文字列）
    for (const k of store.keys()) expect(k).toMatch(/^att\/[^/]+\/[\w-]{32}/)
    const r = (await (await list(env, spouse, t.id)).json()) as {
      attachments: { id: string; hasThumb: boolean }[]
    }
    expect(r.attachments).toEqual([expect.objectContaining({ id, hasThumb: true })])
    const file = await api(env, spouse, `/attachments/${id}/file`)
    expect(file.status).toBe(200)
    expect(file.headers.get('Cache-Control')).toBe('private, no-store')
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(JPEG)
    const small = await api(env, spouse, `/attachments/${id}/file?thumb=1`)
    expect((await small.arrayBuffer()).byteLength).toBe(4)
  })

  it('個人用の Todo の写真は本人だけ（一覧・中身・消す・足す）', async () => {
    const { env, admin, spouse } = await family()
    const t = await todo(env, admin, 'personal')
    const { id } = (await (await upload(env, admin, t.id)).json()) as { id: string }
    expect((await list(env, spouse, t.id)).status).toBe(404)
    expect((await api(env, spouse, `/attachments/${id}/file`)).status).toBe(404)
    expect((await api(env, spouse, `/attachments/${id}`, 'DELETE')).status).toBe(404)
    expect((await upload(env, spouse, t.id)).status).toBe(404)
  })

  it('家族共通から個人用に変えると、写真も本人だけになる（範囲は親に従う）', async () => {
    const { env, admin, spouse } = await family()
    const t = await todo(env, admin, 'shared')
    const { id } = (await (await upload(env, admin, t.id)).json()) as { id: string }
    expect((await api(env, spouse, `/attachments/${id}/file`)).status).toBe(200)
    const p = await api(env, admin, `/todos/${t.id}`, 'PATCH', {
      version: t.version,
      kind: 'personal',
    })
    expect(p.status).toBe(200)
    expect((await api(env, spouse, `/attachments/${id}/file`)).status).toBe(404)
  })

  it('画像でない・大きすぎる物は 400', async () => {
    const { env, admin } = await family()
    const t = await todo(env, admin, 'shared')
    const txt = new File(['x'], 'a.txt', { type: 'text/plain' })
    expect((await upload(env, admin, t.id, txt)).status).toBe(400)
    const big = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'b.jpg', { type: 'image/jpeg' })
    expect((await upload(env, admin, t.id, big)).status).toBe(400)
  })

  it('消すと見えなくなり、毎日の後片付けで R2 の中身も消える。Todo を消したときも', async () => {
    const { env, admin, store, db } = await family()
    const a = await todo(env, admin, 'shared')
    const b = await todo(env, admin, 'shared')
    const { id } = (await (await upload(env, admin, a.id)).json()) as { id: string }
    await upload(env, admin, b.id)
    expect((await api(env, admin, `/attachments/${id}`, 'DELETE')).status).toBe(200)
    expect((await api(env, admin, `/attachments/${id}/file`)).status).toBe(404)
    await api(env, admin, `/todos/${b.id}?version=${b.version}`, 'DELETE')
    expect(store.size).toBe(2)
    expect(await purgeAttachments(env, 1)).toBe(2)
    expect(store.size).toBe(0)
    expect(db.prepare('SELECT count(*) AS n FROM attachments').get()).toEqual({ n: 0 })
  })

  it('R2 が無いときは 503', async () => {
    const { env, admin } = await family()
    const t = await todo(env, admin, 'shared')
    const res = await upload({ ...env, PRIVATE_ASSETS: undefined } as TestEnv, admin, t.id)
    expect(res.status).toBe(503)
  })
})
