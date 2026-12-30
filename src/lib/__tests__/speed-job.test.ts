import { describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { SpeedResult } from '../google/pagespeed'
import { dbSpeedStore, measureSiteNow, runSpeedJob, selectPages, type ScannedPage, type SpeedDeps, type SpeedRun } from '../jobs/speed'
import type { SpeedSample } from '../seo/speed-facts'

const NOW = Date.parse('2026-12-29T20:00:00.000Z')
const HOUR = 3_600_000
const page = (path: string, site = 'a.vn'): ScannedPage => ({ site, path, url: `https://${site}${path}` })
const sample = (url: string, hoursAgo: number, patch: Partial<SpeedSample> = {}): SpeedSample => ({
  url, testedAt: new Date(NOW - hoursAgo * HOUR).toISOString(), performance: 90, lcpMs: 2000, cls: 0, images: [], tips: [], field: null, error: null, ...patch,
})
const good: SpeedResult = { kind: 'sample', reading: { performance: 90, lcpMs: 2000, cls: 0, images: [], tips: [], field: null, error: null } }

interface Setup {
  pages?: ScannedPage[]; samples?: SpeedSample[]; clicks?: Record<string, number>; table?: boolean; key?: string; previous?: SpeedRun
  result?: (url: string) => SpeedResult
  /** Đồng hồ giả chạy thêm chừng này mỗi lần đo. */
  takes?: number
}
function setup(o: Setup = {}) {
  let clock = NOW
  const pages = o.pages ?? [page('/')]
  const saved: SpeedSample[] = []
  const runs: SpeedRun[] = []
  const measure = vi.fn(async (url: string) => { clock += o.takes ?? 0; return (o.result ?? (() => good))(url) })
  const deps: SpeedDeps = {
    now: () => clock,
    apiKey: 'key' in o ? o.key : 'k',
    measure,
    store: {
      hasTable: async () => o.table ?? true,
      activeSites: async () => [...new Set(pages.map(p => p.site))],
      pages: async sites => pages.filter(p => sites.includes(p.site)),
      clicks: async () => new Map([['a.vn', new Map(Object.entries(o.clicks ?? {}))]]),
      samples: async () => new Map([['a.vn', o.samples ?? []]]),
      save: async (_site, s) => { saved.push(s) },
      lastRun: async () => o.previous ?? null,
      saveRun: async r => { runs.push(r) },
    },
  }
  return { deps, measure, saved, runs, urls: () => measure.mock.calls.map(c => c[0]) }
}
const many = (n: number) => [page('/'), ...Array.from({ length: n - 1 }, (_, i) => page(`/p${String(i).padStart(2, '0')}`))]
const paths = (list: { url: string }[]) => list.map(c => new URL(c.url).pathname)

describe('chọn trang', () => {
  it('không có click: trang chủ rồi theo đường dẫn, đủ 5', () => {
    expect(paths(selectPages(many(8).reverse(), undefined, []))).toEqual(['/', '/p00', '/p01', '/p02', '/p03'])
  })
  it('có click: 4 trang nhiều click nhất, bỏ qua www và dấu / cuối', () => {
    const clicks = new Map([['a.vn/p06', 50], ['a.vn/p05', 40]])
    expect(paths(selectPages(many(8), clicks, []))).toEqual(['/', '/p06', '/p05', '/p00', '/p01'])
  })
  it('trang đang vượt ngưỡng ngoài top 5 vẫn đo, đã đạt thì thôi', () => {
    const slow = sample('https://a.vn/p06', 30, { lcpMs: 5000 })
    const fine = sample('https://a.vn/p05', 30)
    expect(paths(selectPages(many(8), undefined, [slow, fine]))).toEqual(['/', '/p00', '/p01', '/p02', '/p03', '/p06'])
  })
})

describe('đo theo lịch', () => {
  it('đến hạn 7 ngày; vượt chưa xác nhận hoặc đo lỗi thì 1 ngày (trừ hao 1 giờ)', async () => {
    const pages = [page('/'), page('/b'), page('/c'), page('/d'), page('/e')]
    const t = setup({
      pages,
      samples: [
        sample('https://a.vn/', 7 * 24 - 1), sample('https://a.vn/b', 7 * 24 - 2),
        sample('https://a.vn/c', 23, { lcpMs: 5000 }), sample('https://a.vn/d', 22, { lcpMs: 5000 }),
        sample('https://a.vn/e', 23, { error: 'hỏng', lcpMs: null, cls: null }),
      ],
    })
    await runSpeedJob(t.deps)
    expect(paths(t.urls().map(url => ({ url }))).sort()).toEqual(['/', '/c', '/e'])
  })

  it('một trang lỗi (hoặc ném lỗi) không dừng đợt; đo lỗi vẫn ghi dòng', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const t = setup({
      pages: many(5),
      result: url => {
        if (url.endsWith('/p00')) return { kind: 'sample', reading: { ...good.reading, lcpMs: null, cls: null, images: null, error: 'trang hỏng' } }
        if (url.endsWith('/p01')) throw new Error('nổ')
        return good
      },
    })
    expect(await runSpeedJob(t.deps)).toMatchObject({ measured: 3, failed: 2, left: 0, problem: null })
    expect(t.saved).toHaveLength(4)
    expect(t.saved.find(s => s.url.endsWith('/p00'))?.error).toBe('trang hỏng')
    expect(t.runs).toHaveLength(1)
  })

  it('thiếu khóa: không gọi Google, ghi lý do và số trang chờ', async () => {
    const t = setup({ pages: many(3), key: undefined })
    expect(await runSpeedJob(t.deps)).toMatchObject({ problem: 'no_key', left: 3, measured: 0 })
    expect(t.measure).not.toHaveBeenCalled()
    expect(t.runs[0].problem).toBe('no_key')
  })

  it.each(['quota', 'bad_key'] as const)('%s: dừng đợt, không ghi dòng đo', async kind => {
    const t = setup({ pages: many(5).concat(many(5).map(p => page(p.path, 'b.vn'))), result: () => ({ kind }) })
    expect(await runSpeedJob(t.deps)).toMatchObject({ problem: kind, measured: 0, failed: 0, left: 10 })
    expect(t.measure).toHaveBeenCalledTimes(4)
    expect(t.saved).toHaveLength(0)
  })

  it('hết 220 giây thì không nhận trang mới, trang chủ các web đi trước', async () => {
    const pages = ['a.vn', 'b.vn', 'c.vn'].flatMap(s => many(5).map(p => page(p.path, s)))
    const t = setup({ pages, takes: 60_000 })
    const run = await runSpeedJob(t.deps)
    expect(t.urls().slice(0, 3)).toEqual(['https://a.vn/', 'https://b.vn/', 'https://c.vn/'])
    expect(run.measured).toBeLessThan(15)
    expect(run.measured + run.left).toBe(15)
    expect(t.saved).toHaveLength(run.measured)
  })

  it('chưa có bảng: ghi lý do, không đo', async () => {
    const t = setup({ table: false })
    expect(await runSpeedJob(t.deps)).toMatchObject({ problem: 'no_table' })
    expect(t.measure).not.toHaveBeenCalled()
  })

  it('không trang nào đến hạn thì giữ kết quả đợt trước; đợt trước có sự cố thì ghi mới', async () => {
    const previous: SpeedRun = { checkedAt: 'cũ', measured: 5, failed: 0, left: 0, problem: null }
    const samples = [sample('https://a.vn/', 2)]
    const kept = setup({ samples, previous })
    expect(await runSpeedJob(kept.deps)).toEqual(previous)
    expect(kept.runs).toHaveLength(0)
    const fresh = setup({ samples, previous: { ...previous, problem: 'quota' } })
    expect(await runSpeedJob(fresh.deps)).toMatchObject({ measured: 0, problem: null })
    expect(fresh.runs).toHaveLength(1)
  })
})

describe('Đo ngay', () => {
  it('bỏ trang vừa đo dưới 1 giờ, đo cả trang chưa đến hạn', async () => {
    const t = setup({ pages: many(3), samples: [sample('https://a.vn/', 0.5), sample('https://a.vn/p00', 2)] })
    expect(await measureSiteNow('a.vn', t.deps)).toEqual({ measured: 2, failed: 0, left: 0, skipped: 1, reason: null })
    expect(t.runs).toHaveLength(0)
  })

  it('không nhận trang mới sau 50 giây để kịp 120 giây', async () => {
    const t = setup({ pages: many(5), takes: 20_000 })
    const out = await measureSiteNow('a.vn', t.deps)
    expect(out.left).toBeGreaterThan(0)
    expect(out.measured + out.left).toBe(5)
  })

  it('báo lý do khi không đo được', async () => {
    expect((await measureSiteNow('a.vn', setup({ key: undefined }).deps)).reason).toContain('PAGESPEED_API_KEY')
    expect((await measureSiteNow('a.vn', setup({ table: false }).deps)).reason).toContain('seo_speed')
    expect((await measureSiteNow('a.vn', setup({ pages: [] }).deps)).reason).toContain('Quét')
    expect((await measureSiteNow('a.vn', setup({ result: () => ({ kind: 'quota' }) }).deps)).reason).toContain('hạn mức')
  })
})

describe('database', () => {
  it('ghi FCP, TBT vào fcp_ms, tbt_ms; thiếu thì null', async () => {
    const rows: unknown[] = []
    const q = {
      insert: async (row: unknown) => { rows.push(row); return { error: null } },
      select: () => q, eq: () => q, order: () => q, range: async () => ({ data: [], error: null }),
    }
    const store = dbSpeedStore({ from: () => q } as unknown as SupabaseClient)
    await store.save('a.vn', sample('https://a.vn/', 0, { fcpMs: 1800, tbtMs: 0 }))
    await store.save('a.vn', sample('https://a.vn/', 0))
    expect(rows).toMatchObject([{ fcp_ms: 1800, tbt_ms: 0 }, { fcp_ms: null, tbt_ms: null }])
  })

  const sb = (error: { code: string; message: string } | null) =>
    ({ from: () => ({ select: () => ({ limit: async () => ({ data: error ? null : [], error }) }) }) }) as unknown as SupabaseClient

  it('nhận ra chưa có bảng, lỗi khác thì ném ra', async () => {
    expect(await dbSpeedStore(sb(null)).hasTable()).toBe(true)
    expect(await dbSpeedStore(sb({ code: 'PGRST205', message: 'không thấy bảng' })).hasTable()).toBe(false)
    await expect(dbSpeedStore(sb({ code: '57014', message: 'quá giờ' })).hasTable()).rejects.toThrow('quá giờ')
  })
})
