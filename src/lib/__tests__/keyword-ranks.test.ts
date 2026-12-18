import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import { addDays } from '../dates'
import { MIN_IMPRESSIONS, rankMoves, rankRows, rankRowsFromSums, splitByPage, type RankSums } from '../keywords/view'
import { createMemoryRepo } from '../repo/memory'
import { createSupabaseRepo } from '../repo/supabase'
import type { GscQueryRow } from '../types'

const END = '2026-12-10'
const row = (query: string, date: string, position: number, impressions: number, clicks = 1): GscQueryRow =>
  ({ hostname: 'a.com', date, query, clicks, impressions, ctr: 0, position })

/** Cộng như hàm SQL `keyword_ranks`: hai kỳ 7 ngày, một dòng mỗi từ khóa (chỉ để dựng dữ liệu đối chiếu). */
function sums(rows: GscQueryRow[], end: string, onlyBoth: boolean): RankSums[] {
  const cut = addDays(end, -7)
  const m = new Map<string, RankSums>()
  for (const r of rows) {
    if (r.date < addDays(end, -13) || r.date > end) continue
    const e = m.get(r.query) ?? { query: r.query, curClicks: 0, curImpressions: 0, curPosWeighted: 0, prevImpressions: 0, prevPosWeighted: 0 }
    if (r.date > cut) { e.curClicks += r.clicks; e.curImpressions += r.impressions; e.curPosWeighted += r.position * r.impressions }
    else { e.prevImpressions += r.impressions; e.prevPosWeighted += r.position * r.impressions }
    m.set(r.query, e)
  }
  return [...m.values()].filter(e => e.curImpressions >= MIN_IMPRESSIONS && (!onlyBoth || e.prevImpressions >= MIN_IMPRESSIONS))
}

describe('rankRowsFromSums cho cùng kết quả với rankRows', () => {
  const rows = [
    row('tăng', '2026-11-30', 12, 50, 5), row('tăng', '2026-12-05', 14, 30, 3), row('tăng', '2026-12-08', 7, 50, 9), row('tăng', '2026-12-10', 6, 40, 4),
    row('giảm', '2026-11-29', 3, 50, 8), row('giảm', '2026-12-08', 18, 50, 2),
    row('mới', '2026-12-09', 4, 80, 6),                       // chỉ có kỳ này: không có delta
    row('ít', '2026-12-09', 1, MIN_IMPRESSIONS - 1),          // dưới ngưỡng: bị bỏ
    row('đúng ngưỡng', '2026-12-09', 20, MIN_IMPRESSIONS, 0), // đúng 10 lượt: giữ
    row('đúng ngưỡng', '2026-12-01', 25, MIN_IMPRESSIONS, 0),
    row('cũ', '2026-11-30', 5, 60),                           // chỉ có kỳ trước: không hiện
    row('ngoài', '2026-11-20', 2, 99),                        // ngoài 14 ngày: bỏ
    row('bằng a', '2026-12-09', 9, 40, 2), row('bằng a', '2026-12-02', 9, 40, 2),
    row('bằng b', '2026-12-09', 9, 40, 2), row('bằng b', '2026-12-02', 9, 40, 2),
  ]
  const approx = (a: ReturnType<typeof rankRows>) => a.map(r => ({ ...r, position: +r.position.toFixed(9), delta: r.delta === null ? null : +r.delta.toFixed(9) }))

  it('một web: cùng tập từ khóa, vị trí, lượt hiển thị và bậc thay đổi; cùng top 10 / ngoài top 10', () => {
    const old = rankRows(rows, END)
    const neu = rankRowsFromSums(sums(rows, END, false))
    const key = (r: { query: string }) => r.query
    expect(approx(neu).sort((a, b) => key(a).localeCompare(key(b)))).toEqual(approx(old).sort((a, b) => key(a).localeCompare(key(b))))
    expect(splitByPage(neu).top.map(key)).toEqual(splitByPage(old).top.map(key))
    expect(splitByPage(neu).beyond.map(key)).toEqual(splitByPage(old).beyond.map(key))
  })
  it('cả hệ thống: chỉ giữ từ khóa đủ lượt ở hai kỳ vẫn cho cùng top tăng/giảm', () => {
    const old = rankMoves(rankRows(rows, END))
    const neu = rankMoves(rankRowsFromSums(sums(rows, END, true)))
    expect(neu.up.map(r => r.query)).toEqual(old.up.map(r => r.query))
    expect(neu.down.map(r => r.query)).toEqual(old.down.map(r => r.query))
    expect(neu.up.map(r => r.query)).toContain('tăng')
    expect(neu.down[0].query).toBe('giảm')
  })
  it('đúng ngưỡng 10 lượt: giữ cả hai kỳ, có delta', () => {
    const r = rankRowsFromSums(sums(rows, END, false)).find(x => x.query === 'đúng ngưỡng')!
    expect(r.delta).toBe(5)
  })
})

/** Supabase giả: mỗi bảng/hàm một danh sách dòng; đếm số lần gọi. */
function fake(tables: Record<string, unknown[]>, rpc?: (name: string, args: unknown) => { data: unknown[] | null; error: { message: string; code?: string } | null }) {
  const asked: Record<string, number> = {}
  const chain = (data: () => unknown) => {
    let range: [number, number] | null = null
    const q: unknown = new Proxy({}, { get: (_, k) => k === 'then'
      ? (done: (v: unknown) => void) => { const v = data() as { data: unknown[] | null; error: unknown }; done(range && v.data ? { ...v, data: v.data.slice(range[0], range[1] + 1) } : v) }
      : (...args: number[]) => { if (k === 'range') range = [args[0], args[1]]; return q } })
    return q
  }
  const sb = {
    from(t: string) { asked[t] = (asked[t] ?? 0) + 1; return chain(() => ({ data: tables[t] ?? [], error: null })) },
    rpc(name: string, args: unknown) { asked[name] = (asked[name] ?? 0) + 1; return chain(() => rpc ? rpc(name, args) : { data: [], error: null }) },
  }
  return { asked, sb: sb as unknown as SupabaseClient }
}
const dom = [
  { id: 'd1', hostname: 'a.com', display_name: 'A', deployed_override: null, domain_groups: null },
  { id: 'd2', hostname: 'b.com', display_name: 'B', deployed_override: null, domain_groups: null },
]
const rk = (domain_id: string, query: string, over: Record<string, unknown> = {}) => ({
  domain_id, query, cur_clicks: 5, cur_impressions: 100, cur_pos_weighted: 500, prev_impressions: 100, prev_pos_weighted: 900, mock_only: false, ...over,
})

describe('repo.keywordRanks (Supabase)', () => {
  it('toàn hệ thống: một lần gọi hàm, nhóm theo web, bỏ web không có trong danh sách', async () => {
    const { asked, sb } = fake({ domains: dom }, () => ({ data: [rk('d1', 'x'), rk('d2', 'y'), rk('gone', 'z')], error: null }))
    const repo = createSupabaseRepo(sb)
    const out = await repo.keywordRanks(END)
    await repo.keywordRanks(END)
    expect(asked.keyword_ranks).toBe(1)
    expect(asked.gsc_queries).toBeUndefined()
    expect([...out.keys()].sort()).toEqual(['a.com', 'b.com'])
    expect(out.get('a.com')![0]).toMatchObject({ query: 'x', position: 5, impressions: 100, delta: 4 })
  })
  it('một web: chỉ truyền domain đó, web lạ trả rỗng không gọi hàm', async () => {
    let seen: unknown
    const { asked, sb } = fake({ domains: dom }, (_, args) => { seen = args; return { data: [rk('d2', 'y')], error: null } })
    const repo = createSupabaseRepo(sb)
    expect((await repo.keywordRanks(END, 'b.com')).get('b.com')).toHaveLength(1)
    expect(seen).toEqual({ p_end: END, p_domain: 'd2' })
    expect((await repo.keywordRanks(END, 'khong-co.com')).size).toBe(0)
    expect(asked.keyword_ranks).toBe(1)
  })
  it('dòng mô phỏng của web không truy cập được bị ẩn; dữ liệu thật giữ nguyên', async () => {
    const { sb } = fake(
      { domains: [{ ...dom[0], uptime_checks: [{ checked_at: '2026-12-09T00:00:00Z', status_code: 500, ok: false, response_ms: null }] }, dom[1]] },
      () => ({ data: [rk('d1', 'giả', { mock_only: true }), rk('d1', 'thật'), rk('d2', 'giả khác', { mock_only: true })], error: null }),
    )
    const out = await createSupabaseRepo(sb, new Date('2026-12-10T00:00:00Z')).keywordRanks(END)
    expect(out.get('a.com')!.map(r => r.query)).toEqual(['thật'])
    expect(out.get('b.com')!.map(r => r.query)).toEqual(['giả khác'])   // chưa có lần đo nào → không bị coi là không truy cập được
  })
  it('hàm chưa tồn tại: lùi về đọc dòng thô và cho cùng kết quả', async () => {
    const raw = [
      ...['2026-12-01', '2026-12-02'].map(d => ({ date: d, query: 'x', clicks: 1, impressions: 50, ctr: 0, position: 9, source: 'gsc' })),
      ...['2026-12-08', '2026-12-09'].map(d => ({ date: d, query: 'x', clicks: 1, impressions: 50, ctr: 0, position: 4, source: 'gsc' })),
    ]
    const { asked, sb } = fake({ domains: [dom[0]], gsc_queries: raw }, () => ({ data: null, error: { message: 'x', code: 'PGRST202' } }))
    const out = await createSupabaseRepo(sb).keywordRanks(END, 'a.com')
    expect(asked.gsc_queries).toBe(1)
    expect(out.get('a.com')).toEqual([{ query: 'x', position: 4, impressions: 100, delta: 5 }])
  })
  it('lỗi khác (không phải thiếu hàm) được ném ra', async () => {
    const { sb } = fake({ domains: dom }, () => ({ data: null, error: { message: 'hỏng', code: '500' } }))
    await expect(createSupabaseRepo(sb).keywordRanks(END)).rejects.toThrow('hỏng')
  })
  it('hơn 1.000 dòng: lấy đủ qua nhiều trang', async () => {
    const many = Array.from({ length: 2300 }, (_, i) => rk('d1', `q${i}`))
    const { sb } = fake({ domains: dom }, () => ({ data: many, error: null }))
    expect((await createSupabaseRepo(sb).keywordRanks(END)).get('a.com')).toHaveLength(2300)
  })
})

describe('repo.keywordRanks (bộ nhớ, dùng làm chuẩn)', () => {
  it('cho cùng kết quả với rankRows trên dữ liệu mô phỏng', async () => {
    const repo = createMemoryRepo(new Date('2026-12-18T00:00:00Z'))
    const end = repo.dataEnd()
    const host = (await repo.listDomains())[0].hostname
    const got = (await repo.keywordRanks(end, host)).get(host)!
    expect(got).toEqual(rankRows(await repo.gscQueries(host, addDays(end, -13), end), end))
  })
})
