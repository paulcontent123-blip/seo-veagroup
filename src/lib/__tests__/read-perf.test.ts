import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import { loadAuditItems } from '../audit/load'
import { createMemoryRepo } from '../repo/memory'
import { createSupabaseRepo } from '../repo/supabase'
import type { PageData } from '../seo/parse'
import { sessionRedirect } from '../users/redirect'
import { loadDomainRows } from '../views'
import { parsePeriod } from '../period'

describe('sessionRedirect (thứ tự: đăng nhập, tài khoản hoạt động, đổi mật khẩu)', () => {
  it('chưa đăng nhập → /login', () => expect(sessionRedirect(null)).toBe('/login'))
  it('tài khoản bị khóa → đăng xuất, kể cả khi còn phải đổi mật khẩu', () =>
    expect(sessionRedirect({ status: 'disabled', mustChangePassword: true })).toBe('/auth/signout?reason=disabled'))
  it('phải đổi mật khẩu → trang đổi mật khẩu', () =>
    expect(sessionRedirect({ status: 'active', mustChangePassword: true })).toBe('/account/password'))
  it('bình thường → vào được', () => expect(sessionRedirect({ status: 'active', mustChangePassword: false })).toBeNull())
})

describe('alerts(): chỉ cảnh báo của web đang hoạt động, giữ thứ tự', () => {
  it('bỏ dòng của domain không có trong danh sách', async () => {
    const tables: Record<string, unknown[]> = {
      domains: [{ id: 'd1', hostname: 'a.com', display_name: 'A', deployed_override: null, domain_groups: null }],
      alerts: [
        { id: 'x1', domain_id: 'd1', type: 't', severity: 'high', message: 'm', status: 'open', created_at: '2026-12-02', period_start: null, period_end: null, acked_at: null, resolved_at: null, resolved_by: null },
        { id: 'x2', domain_id: 'gone', type: 't', severity: 'high', message: 'm', status: 'open', created_at: '2026-12-01', period_start: null, period_end: null, acked_at: null, resolved_at: null, resolved_by: null },
      ],
    }
    const sb = { from: (t: string) => { const q: unknown = new Proxy({}, { get: (_, k) => k === 'then' ? (d: (v: unknown) => void) => d({ data: tables[t] ?? [], error: null }) : () => q }); return q } } as unknown as SupabaseClient
    const out = await createSupabaseRepo(sb).alerts()
    expect(out.map(a => a.id)).toEqual(['x1'])
    expect(out[0].hostname).toBe('a.com')
  })
})

describe('loadAuditItems / loadDomainRows với hostname', () => {
  const repo = createMemoryRepo(new Date('2026-12-18T00:00:00Z'))
  const period = parsePeriod({}, repo.dataEnd())
  const page = (url: string, over: Partial<PageData> = {}): PageData => ({
    url, path: new URL(url).pathname, status: 200, error: null, title: null, description: null, h1: [], canonical: null,
    robots: null, ogTitle: null, hasOgImage: false, jsonld: [], images: 0, imagesNoAlt: 0, textSample: '', ...over,
  })

  it('một web = đúng dòng của web đó trong bản toàn hệ thống', async () => {
    const host = (await repo.listDomains())[3].hostname
    const all = await loadDomainRows(repo, period)
    const one = await loadDomainRows(repo, period, undefined, host)
    expect(one).toEqual(all.filter(r => r.domain.hostname === host))
  })

  it('lỗi quét trang gán đúng web; có hostname cho cùng kết quả như lọc từ toàn hệ thống', async () => {
    const hosts = (await repo.listDomains()).slice(0, 3).map(d => d.hostname)
    const rows = hosts.flatMap((h, i) => [page(`https://${h}/`), page(`https://${h}/a`, { title: i ? 'x' : null })].map(p => ({ site: h, page: p })))
    const scanned = Promise.resolve({ rows, siteChecks: new Map() })
    const latest = Promise.resolve(new Map())
    const all = await loadAuditItems(repo, null, { scanned, latest })
    const one = await loadAuditItems(repo, null, { hostname: hosts[0], scanned, latest })
    expect(all.some(i => i.hostname === hosts[1] && i.kind === 'seo')).toBe(true)
    expect(one).toEqual(all.filter(i => i.hostname === hosts[0]))
  })
})
