import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import { createSupabaseRepo } from '../repo/supabase'

/** Supabase giả: đếm số lần mỗi bảng được hỏi, mọi truy vấn trả rỗng. */
function fake(rows: Record<string, unknown[]> = {}) {
  const asked: Record<string, number> = {}
  const sb = {
    from(table: string) {
      asked[table] = (asked[table] ?? 0) + 1
      let range: [number, number] | null = null
      const q: unknown = new Proxy({}, {
        get: (_, key) => key === 'then'
          ? (done: (v: unknown) => void) => done({ data: (rows[table] ?? []).slice(range?.[0] ?? 0, range ? range[1] + 1 : undefined), error: null })
          : (...args: number[]) => { if (key === 'range') range = [args[0], args[1]]; return q },
      })
      return q
    },
  }
  return { asked, sb: sb as unknown as SupabaseClient }
}

describe('Repo trong một lần mở trang', () => {
  it('hỏi song song hoặc hỏi lại cùng một thứ chỉ đọc một lần', async () => {
    const { asked, sb } = fake()
    const repo = createSupabaseRepo(sb)
    await Promise.all([repo.listDomains(), repo.listDomains(), repo.alerts(), repo.uptime(undefined, 1)])
    await Promise.all([repo.alerts(), repo.uptime(undefined, 1)])
    expect(asked).toEqual({ domains: 1, alerts: 1, uptime_checks: 1 })
  })
  it('tham số khác thì đọc riêng; repo mới đọc lại', async () => {
    const { asked, sb } = fake()
    const repo = createSupabaseRepo(sb)
    await repo.gscDaily('2026-11-01', '2026-11-30')
    await repo.gscDaily('2026-10-01', '2026-11-30')
    await createSupabaseRepo(sb).gscDaily('2026-11-01', '2026-11-30')
    expect(asked.gsc_daily).toBe(3)
  })
  it('bảng hơn 1.000 dòng: lấy đủ, đúng thứ tự', async () => {
    const gsc = Array.from({ length: 6500 }, (_, i) => ({ domain_id: 'd1', date: '2026-11-01', clicks: i, impressions: 1, ctr: 0, position: 1, source: 'gsc' }))
    const { sb } = fake({ gsc_daily: gsc, domains: [{ id: 'd1', hostname: 'a.com', display_name: 'A', deployed_override: null, domain_groups: null }] })
    const out = await createSupabaseRepo(sb).gscDaily('2026-11-01', '2026-11-30')
    expect(out.map(r => r.clicks)).toEqual(gsc.map(r => r.clicks))
  })
  it('số thật: không hỏi uptime để ẩn số mô phỏng', async () => {
    const { asked, sb } = fake({ gsc_daily: [{ domain_id: 'd1', date: '2026-11-01', source: 'gsc' }] })
    await createSupabaseRepo(sb).gscDaily('2026-11-01', '2026-11-30')
    expect(asked).toEqual({ domains: 1, gsc_daily: 1 })
  })
})

describe('Đọc theo khoảng ngày: khoảng nằm trong khoảng đã đọc thì không hỏi DB lại', () => {
  const dom = [
    { id: 'd1', hostname: 'a.com', display_name: 'A', deployed_override: null, domain_groups: null },
    { id: 'd2', hostname: 'b.com', display_name: 'B', deployed_override: null, domain_groups: null },
  ]
  // Bản giả này không lọc theo ngày/domain như Postgres, nên dữ liệu đã nằm đúng khoảng: kiểm tra phần lọc của repo.
  const day = (n: number) => `2026-11-${String(n).padStart(2, '0')}`
  const rows = (ids: string[], source = 'gsc') => ids.flatMap(id => Array.from({ length: 10 }, (_, i) =>
    ({ domain_id: id, date: day(i + 1), clicks: i, impressions: 1, ctr: 0, position: 1, source })))

  it('khoảng nhỏ sau khoảng lớn: không đọc thêm, kết quả đúng khoảng, giữ thứ tự', async () => {
    const { asked, sb } = fake({ gsc_daily: rows(['d1', 'd2']), domains: dom })
    const repo = createSupabaseRepo(sb)
    const wide = await repo.gscDaily(day(1), day(10))
    const narrow = await repo.gscDaily(day(3), day(5))
    expect(asked.gsc_daily).toBe(1)
    expect(narrow).toEqual(wide.filter(r => r.date >= day(3) && r.date <= day(5)))
    expect(narrow).toHaveLength(6)
  })
  it('một domain sau bản toàn hệ thống: lọc đúng domain, không đọc thêm', async () => {
    const { asked, sb } = fake({ gsc_daily: rows(['d1', 'd2']), domains: dom })
    const repo = createSupabaseRepo(sb)
    await repo.gscDaily(day(1), day(10))
    const one = await repo.gscDaily(day(2), day(4), 'b.com')
    expect(asked.gsc_daily).toBe(1)
    expect(one.map(r => r.hostname)).toEqual(['b.com', 'b.com', 'b.com'])
  })
  it('khoảng rộng hơn, hoặc toàn hệ thống sau bản một domain: phải đọc DB', async () => {
    const { asked, sb } = fake({ gsc_daily: rows(['d1']), domains: dom })
    const repo = createSupabaseRepo(sb)
    await repo.gscDaily(day(3), day(5), 'a.com')
    await repo.gscDaily(day(1), day(5), 'a.com')
    await repo.gscDaily(day(3), day(5))
    expect(asked.gsc_daily).toBe(3)
  })
  it('hỏi đồng thời khoảng lớn rồi nhỏ: một lần đọc; GA4 cũng vậy', async () => {
    const ga = Array.from({ length: 5 }, (_, i) => ({ domain_id: 'd1', date: day(i + 1), sessions: 1, total_users: 1, new_users: 1, engaged_sessions: 1, engagement_rate: 1, avg_session_duration: 1, source: 'ga4' }))
    const { asked, sb } = fake({ ga4_daily: ga, domains: dom })
    const repo = createSupabaseRepo(sb)
    const [a, b] = await Promise.all([repo.ga4Daily(day(1), day(5)), repo.ga4Daily(day(2), day(3))])
    expect(asked.ga4_daily).toBe(1)
    expect(a).toHaveLength(5)
    expect(b.map(r => r.date)).toEqual([day(2), day(3)])
  })
  it('lần đọc gốc lỗi: lần hỏi sau thử lại', async () => {
    let fail = true
    const asked = { n: 0 }
    const sb = { from(table: string) {
      if (table === 'gsc_daily') asked.n++
      const q: unknown = new Proxy({}, { get: (_, key) => key === 'then'
        ? (done: (v: unknown) => void) => done(table === 'gsc_daily' && fail ? { data: null, error: { message: 'boom' } } : { data: [], error: null })
        : () => q })
      return q
    } } as unknown as SupabaseClient
    const repo = createSupabaseRepo(sb)
    await expect(repo.gscDaily(day(1), day(5))).rejects.toThrow('boom')
    fail = false
    await expect(repo.gscDaily(day(1), day(5))).resolves.toEqual([])
    expect(asked.n).toBe(2)
  })
})
