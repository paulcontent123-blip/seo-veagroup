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
