import { app } from './index'

describe('/api', () => {
  it('health は ok を返す', async () => {
    const res = await app.request('/api/health')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
  })

  it('無い所は 404 と決まった形のエラー', async () => {
    const res = await app.request('/api/nothing')
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: { code: 'not_found', message: '見つかりません' } })
  })
})
