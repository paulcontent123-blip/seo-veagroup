import { afterEach, describe, expect, it } from 'vitest'
import { NextRequest } from 'next/server'
import { middleware } from '../../middleware'
import { cronGuard } from '../jobs/guard'

const saved = { ...process.env }
afterEach(() => { process.env = { ...saved } })

describe('middleware và route cron', () => {
  it('/api/cron/* đi qua dù production chưa cấu hình Supabase (route tự bảo vệ bằng secret)', async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    ;(process.env as Record<string, string>).APP_ENV = 'production'
    const res = await middleware(new NextRequest('http://localhost/api/cron/sync'))
    expect(res.status).toBe(200)
    expect(res.headers.get('x-middleware-next')).toBe('1')
  })
  it('trang khác vẫn bị chặn như cũ khi production chưa cấu hình', async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    ;(process.env as Record<string, string>).APP_ENV = 'production'
    expect((await middleware(new NextRequest('http://localhost/alerts'))).status).toBe(503)
    expect((await middleware(new NextRequest('http://localhost/api/cronx/sync'))).status).toBe(503)
    expect((await middleware(new NextRequest('http://localhost/api/other'))).status).toBe(503)
  })
})

describe('cronGuard', () => {
  const req = (auth?: string) => new Request('http://localhost/api/cron/sync', { headers: auth ? { authorization: auth } : {} })
  const SECRET = 'a-very-long-random-secret-123456'
  const set = (k: string, v?: string) => { if (v === undefined) delete process.env[k]; else (process.env as Record<string, string>)[k] = v }

  it('server chưa đặt CRON_SECRET → 503, kể cả khi không gửi header', async () => {
    set('CRON_SECRET', undefined)
    expect((cronGuard(req()))?.status).toBe(503)
    expect((cronGuard(req('Bearer abc')))?.status).toBe(503)
  })
  it('thiếu hoặc sai secret → 401', () => {
    set('CRON_SECRET', SECRET)
    expect(cronGuard(req())?.status).toBe(401)
    expect(cronGuard(req('Bearer wrong-wrong-wrong-wrong'))?.status).toBe(401)
  })
  it('đúng secret nhưng chưa cấu hình Supabase → 503', () => {
    set('CRON_SECRET', SECRET)
    set('NEXT_PUBLIC_SUPABASE_URL', undefined)
    set('SUPABASE_SERVICE_ROLE_KEY', undefined)
    expect(cronGuard(req(`Bearer ${SECRET}`))?.status).toBe(503)
  })
  it('đủ cấu hình và đúng secret → cho qua; phản hồi lỗi có no-store', () => {
    set('CRON_SECRET', SECRET)
    set('NEXT_PUBLIC_SUPABASE_URL', 'http://localhost:54321')
    set('SUPABASE_SERVICE_ROLE_KEY', 'service-role')
    expect(cronGuard(req(`Bearer ${SECRET}`))).toBeNull()
    expect(cronGuard(req())?.headers.get('cache-control')).toBe('no-store')
  })
})
