import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import { loadUptimeStats } from '../jobs/uptime-read'
import { syncIsStale } from '../views'

/** Supabase giả: hàm SQL trả `rpc`, bảng uptime_checks có `rows` và chỉ trả theo trang. */
function fake(rpc: { data?: unknown; error?: { code: string; message: string } }, rows: object[] = []) {
  let pages = 0
  const q: Record<string, unknown> = {}
  for (const k of ['select', 'gte', 'order']) q[k] = () => q
  q.range = (a: number, b: number) => { pages++; return Promise.resolve({ data: rows.slice(a, b + 1), error: null }) }
  return { pages: () => pages, sb: { rpc: async () => ({ data: null, error: null, ...rpc }), from: () => q } as unknown as SupabaseClient }
}
const domains = [{ id: 'd1', hostname: 'a.com' }]
const check = (i: number, ok: boolean) => ({ domain_id: 'd1', checked_at: new Date(Date.UTC(2026, 11, 12) + i * 60_000).toISOString(), status_code: ok ? 200 : 503, ok, response_ms: ok ? 100 : null })

describe('đọc số đo cho luật cảnh báo', () => {
  it('chưa áp migration: đọc đủ mọi trang, lần đo cuối là lần mới nhất', async () => {
    const rows = Array.from({ length: 2500 }, (_, i) => check(i, i < 2497))
    const f = fake({ error: { code: 'PGRST202', message: 'not found' } }, rows)
    const s = (await loadUptimeStats(f.sb, domains, 3)).get('a.com')!
    expect(f.pages()).toBe(3)
    expect(s.okCount).toBe(2497)
    expect(s.tail.map(c => c.ok)).toEqual([false, false, false])
  })
  it('đã áp: dùng số database gộp, không đọc bảng', async () => {
    const f = fake({ data: [{ domain_id: 'd1', ok_count: 5, ok_avg_ms: 1200, has_ok: true, tail: [check(1, true)] }] })
    expect((await loadUptimeStats(f.sb, domains, 3)).get('a.com')).toMatchObject({ okCount: 5, okAvgMs: 1200, hasOk: true })
    expect(f.pages()).toBe(0)
  })
  it('lỗi khác không bị nuốt', async () => {
    await expect(loadUptimeStats(fake({ error: { code: '42501', message: 'denied' } }).sb, domains, 3)).rejects.toThrow('denied')
  })
})

describe('số liệu đã cũ', () => {
  const now = Date.parse('2026-12-14T12:00:00Z')
  it('quá 36 giờ hoặc chưa từng đồng bộ', () => {
    expect(syncIsStale(null, now)).toBe(true)
    expect(syncIsStale('2026-12-13T00:00:00Z', now)).toBe(false)
    expect(syncIsStale('2026-12-12T23:00:00Z', now)).toBe(true)
  })
})
