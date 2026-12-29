import type { SupabaseClient } from '@supabase/supabase-js'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  AUTO_FIX_UNTIL_MS, DEFAULT_SCHEDULE, dueSites, isOverdue, parseLastRun, parseSchedule, runBatch, STOP_AFTER_MS, type BatchDeps, type ScanRef, type SiteOutcome,
} from '../jobs/seo-schedule'

vi.mock('server-only', () => ({}))

const NOW = Date.parse('2027-01-01T19:00:10Z')
const DAY = 86_400_000
const scan = (site: string, ago: number, status = 'success'): ScanRef => ({ site, startedAt: new Date(NOW - ago).toISOString(), status })
const S3 = DEFAULT_SCHEDULE, S7 = { ...S3, everyDays: 7 as const }

describe('cài đặt lịch', () => {
  it('mặc định 3 ngày, đang bật, KHÔNG tự sửa; giá trị lạ về mặc định', () => {
    expect(parseSchedule(undefined)).toEqual({ everyDays: 3, paused: false, autoFix: false })
    expect(parseSchedule({ everyDays: 1, paused: 'x', autoFix: 1 })).toEqual(DEFAULT_SCHEDULE)
    expect(parseSchedule({ everyDays: 7, paused: true, autoFix: true })).toEqual({ everyDays: 7, paused: true, autoFix: true })
  })
})

describe('web đến hạn', () => {
  it('chu kỳ 3 ngày: lần trước cùng giờ, muộn hơn vài phút, vẫn đến hạn sau đúng 3 đêm; 2 đêm thì chưa', () => {
    expect(dueSites(['a'], [scan('a', 3 * DAY - 4 * 60_000)], S3, NOW)).toEqual(['a'])
    expect(dueSites(['a'], [scan('a', 2 * DAY)], S3, NOW)).toEqual([])
  })
  it('chu kỳ 7 ngày: 6 ngày chưa đến hạn, 7 ngày thì đến', () => {
    expect(dueSites(['a', 'b'], [scan('a', 6 * DAY), scan('b', 7 * DAY)], S7, NOW)).toEqual(['b'])
  })
  it.each([S3, S7])('trừ hao đúng 1 giờ (chu kỳ $everyDays ngày): sớm hơn quá 1 giờ thì chưa đến hạn', schedule => {
    const edge = schedule.everyDays * DAY - 3_600_000
    expect(dueSites(['a'], [scan('a', edge)], schedule, NOW)).toEqual(['a'])
    expect(dueSites(['a'], [scan('a', edge - 1000)], schedule, NOW)).toEqual([])
  })
  it('chưa quét lần nào hoặc chỉ có lượt hỏng thì đến hạn', () => {
    expect(dueSites(['moi', 'hong'], [scan('hong', DAY, 'failed')], S3, NOW)).toEqual(['hong', 'moi'])
  })
  it('lượt hỏng mới hơn không che mất lượt thành công còn trong hạn', () => {
    expect(dueSites(['a'], [scan('a', 1000, 'failed'), scan('a', DAY)], S3, NOW)).toEqual([])
  })
  it('đang quét dở thì bỏ qua; ghi "đang chạy" từ lâu là lượt đã chết nên không chặn', () => {
    expect(dueSites(['a', 'b'], [scan('a', 60_000, 'running'), scan('b', 3_600_000, 'running')], S3, NOW)).toEqual(['b'])
  })
  it('lâu chưa quét nhất đi trước', () => {
    expect(dueSites(['a', 'b', 'c'], [scan('a', 4 * DAY), scan('b', 9 * DAY)], S3, NOW)).toEqual(['c', 'b', 'a'])
  })
  it('tạm dừng thì không web nào', () => {
    expect(dueSites(['a'], [], { ...S3, paused: true }, NOW)).toEqual([])
  })
})

describe('một đợt quét', () => {
  const rig = (step: number, outcome: (s: string) => SiteOutcome | Error = () => ({ pages: 5 })) => {
    let t = NOW
    const calls: [string, boolean][] = [], tallied: string[][] = []
    const deps: BatchDeps = {
      async scan(site, auto) { calls.push([site, auto]); t += step; const o = outcome(site); if (o instanceof Error) throw o; return o },
      async tally(sites) { tallied.push(sites); return { opened: 1, fixed: 2, reopened: 3 } },
      now: () => t,
    }
    return { deps, calls, tallied }
  }
  it('web hỏng (trả lỗi hoặc ném lỗi) không dừng cả đợt và được nêu tên', async () => {
    const r = rig(1000, s => (s === 'b' ? { error: 'không vào được' } : s === 'c' ? new Error('vỡ') : { pages: 5 }))
    const out = await runBatch(['a', 'b', 'c', 'd'], S3, r.deps)
    expect(out).toMatchObject({ due: 4, scanned: 2, left: 0, opened: 1, fixed: 2, reopened: 3 })
    expect(out.failed).toEqual([{ site: 'b', error: 'không vào được' }, { site: 'c', error: 'vỡ' }])
    expect(r.tallied).toEqual([['a', 'd']])
  })
  it('hết thời gian thì dừng, web còn lại để đêm sau', async () => {
    const r = rig(STOP_AFTER_MS / 2)
    expect(await runBatch(['a', 'b', 'c', 'd'], S3, r.deps)).toMatchObject({ scanned: 2, left: 2 })
  })
  it('mặc định không bao giờ tự sửa', async () => {
    const r = rig(1000)
    await runBatch(['a', 'b'], S3, r.deps)
    expect(r.calls.every(([, auto]) => !auto)).toBe(true)
  })
  it('bật tự sửa: chỉ trong phần đầu của đợt, sau đó chỉ quét', async () => {
    const r = rig(AUTO_FIX_UNTIL_MS / 2 + 1, () => ({ pages: 5, fixed: 4 }))
    const out = await runBatch(['a', 'b', 'c'], { ...S3, autoFix: true }, r.deps)
    expect(r.calls).toEqual([['a', true], ['b', true], ['c', false]])
    expect(out.autoFixed).toBe(12)
  })
  it('chặn an toàn kích hoạt thì ghi tên web và lý do', async () => {
    const r = rig(1000, () => ({ pages: 5, fixed: 0, reverted: true, note: 'trang lỗi mới' }))
    expect((await runBatch(['a'], { ...S3, autoFix: true }, r.deps)).reverted).toEqual([{ site: 'a', reason: 'trang lỗi mới' }])
  })
})

describe('lịch ngừng chạy', () => {
  const last = (ago: number) => ({ checkedAt: new Date(NOW - ago).toISOString(), batch: null })
  it('quá 2 ngày thì báo; một đêm lỡ, chưa chạy lần nào hoặc đang tạm dừng thì không', () => {
    expect(isOverdue(last(2 * DAY + 1000), S3, NOW)).toBe(true)
    expect(isOverdue(last(DAY), S3, NOW)).toBe(false)
    expect(isOverdue(null, S3, NOW)).toBe(false)
    expect(isOverdue(last(9 * DAY), { ...S3, paused: true }, NOW)).toBe(false)
  })
  it('kết quả lưu hỏng thì coi như chưa chạy', () => {
    expect(parseLastRun({ checkedAt: 5 })).toBeNull()
    expect(parseLastRun(undefined)).toBeNull()
  })
  const saved = { at: new Date(NOW).toISOString(), due: 1, scanned: 1, left: 0, opened: null, fixed: 0, reopened: null, autoFixed: 0, failed: [], reverted: [] }
  it('số đếm null lưu rồi đọc lại vẫn là null, số 0 vẫn là 0', () => {
    expect(parseLastRun({ checkedAt: saved.at, batch: saved })).toEqual({ checkedAt: saved.at, batch: saved })
  })
  it('phân biệt chưa web nào đến hạn với dữ liệu đợt bị hỏng', () => {
    expect(parseLastRun({ checkedAt: saved.at, batch: null })).toEqual({ checkedAt: saved.at, batch: null })
    for (const batch of [{}, [], 'x', undefined]) expect(parseLastRun({ checkedAt: saved.at, batch })?.broken).toBe(true)
    expect(parseLastRun({ checkedAt: saved.at, batch: null, broken: true })?.broken).toBe(true)
  })
  it('dòng ở trang Audit ghi đúng chữ cho từng trường hợp', async () => {
    const { ScanRunLine } = await import('../../app/(dashboard)/audit/ScanRunLine')
    const text = (value: unknown) => renderToStaticMarkup(createElement(ScanRunLine, { schedule: S3, last: parseLastRun(value), now: NOW }))
      .replace(/<!-- -->/g, '').replace(/<[^>]+>/g, '')
    const checkedAt = saved.at
    expect(text(undefined)).toContain('chưa chạy lần nào')
    expect(text({ checkedAt, batch: null })).toContain('chưa có web nào đến hạn')
    expect(text({ checkedAt, batch: {} })).toContain('chưa có dữ liệu đợt quét')
    expect(text({ checkedAt, batch: saved })).toContain('chưa đếm được lỗi mới, 0 đã sửa, chưa đếm được quay lại')
  })
})

describe('route /api/cron/seo-scan', () => {
  afterEach(() => { vi.unstubAllEnvs() })
  it('thiếu hoặc sai secret trả 401, không chạm DB', async () => {
    vi.stubEnv('CRON_SECRET', 'x'.repeat(40))
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://x.supabase.co'); vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'k')
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const { GET } = await import('../../app/api/cron/seo-scan/route')
    expect((await GET(new Request('https://a/api/cron/seo-scan'))).status).toBe(401)
    expect((await GET(new Request('https://a/api/cron/seo-scan', { headers: { authorization: 'Bearer sai' } }))).status).toBe(401)
    expect(fetchSpy).not.toHaveBeenCalled()
    fetchSpy.mockRestore()
  })
})

describe('runScheduledScan với DB giả', () => {
  const fake = (value: unknown, scans: unknown[] = []) => {
    const writes: { table: string; payload: Record<string, unknown> }[] = []
    const sb = { from(table: string) {
      const q: Record<string, unknown> = {}
      for (const n of ['select', 'eq', 'in', 'gte', 'order', 'limit']) q[n] = () => q
      q.upsert = (payload: Record<string, unknown>) => { writes.push({ table, payload }); return Promise.resolve({ error: null }) }
      q.then = (ok: (v: unknown) => unknown) => ok({ error: null, data: table === 'app_settings' ? value : table === 'domains' ? [{ hostname: 'a.com' }] : scans })
      return q
    } } as unknown as SupabaseClient
    return { sb, writes }
  }
  it('không web nào đến hạn: không quét, vẫn ghi đã chạy và giữ kết quả đợt trước', async () => {
    const { runScheduledScan } = await import('../jobs/seo-scan')
    const batch = { at: new Date(NOW - DAY).toISOString(), due: 15, scanned: 15, left: 0, opened: 0, fixed: 0, reopened: 0, autoFixed: 0, failed: [], reverted: [] }
    const f = fake([{ key: 'seo_scan_last_run', value: { checkedAt: 'cũ', batch } }], [{ site: 'a.com', started_at: new Date(NOW - DAY).toISOString(), status: 'success' }])
    expect(await runScheduledScan(f.sb, () => NOW)).toEqual({ paused: false, batch: null })
    expect(f.writes).toEqual([{ table: 'app_settings', payload: { key: 'seo_scan_last_run', value: { checkedAt: new Date(NOW).toISOString(), batch } } }])
  })
  it('đếm một số thất bại: chỉ số đó là null, hai số kia vẫn có', async () => {
    const { runScheduledScan } = await import('../jobs/seo-scan')
    const store = await import('../seo/store')
    vi.spyOn(store, 'runScan').mockResolvedValue({ pages: 1 })
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const sb = { from(table: string) {
      let column = ''
      const q: Record<string, unknown> = {}
      for (const n of ['select', 'eq', 'in', 'order', 'limit']) q[n] = () => q
      q.gte = (c: string) => { column = c; return q }
      q.upsert = () => Promise.resolve({ error: null })
      q.then = (ok: (v: unknown) => unknown) => ok(table === 'seo_issue_tracking'
        ? (column === 'fixed_at' ? { error: { message: 'mất kết nối' }, count: null } : { error: null, count: column === 'first_seen' ? 2 : 0 })
        : { error: null, data: table === 'domains' ? [{ hostname: 'a.com' }] : [] })
      return q
    } } as unknown as SupabaseClient
    expect((await runScheduledScan(sb, () => NOW)).batch).toMatchObject({ scanned: 1, opened: 2, fixed: null, reopened: 0 })
    expect(log).toHaveBeenCalledTimes(1)
    vi.restoreAllMocks()
  })
  it('đêm không web nào đến hạn không xóa dấu dữ liệu đợt bị hỏng', async () => {
    const { runScheduledScan } = await import('../jobs/seo-scan')
    const f = fake([{ key: 'seo_scan_last_run', value: { checkedAt: 'cũ', batch: {} } }], [{ site: 'a.com', started_at: new Date(NOW - DAY).toISOString(), status: 'success' }])
    await runScheduledScan(f.sb, () => NOW)
    expect(parseLastRun(f.writes[0].payload.value)).toMatchObject({ batch: null, broken: true })
  })
  it('tạm dừng: không quét web nào dù đã quá hạn', async () => {
    const { runScheduledScan } = await import('../jobs/seo-scan')
    const f = fake([{ key: 'seo_scan_schedule', value: { everyDays: 3, paused: true } }])
    expect(await runScheduledScan(f.sb, () => NOW)).toEqual({ paused: true, batch: null })
    expect(f.writes.map(w => w.table)).toEqual(['app_settings'])
  })
})
