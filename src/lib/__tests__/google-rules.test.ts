import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { attachGoogle, googleObserved, queryShares, type AuditPage, type IndexFact, type QueryFact } from '../seo/google-facts'
import { parsePage } from '../seo/parse'
import { findIssues } from '../seo/rules'
import { diffIssues, type Observed, type TrackRow } from '../seo/tracking'
import { loadGoogleFacts } from '../seo/tracking-io'

const T1 = '2026-12-20T00:00:00Z'
const T2 = '2026-12-23T00:00:00Z'
const HOME = 'https://a.com/'
const GOOGLE = ['not_indexed', 'google_canonical_diff', 'keyword_cannibal']

const index = (over: Partial<IndexFact> = {}): IndexFact =>
  ({ verdict: 'NEUTRAL', coverageState: 'Đã đọc nhưng chưa index', googleCanonical: null, userCanonical: null, lastCrawlTime: null, checkedAt: T1, ...over })
const page = (url = HOME, fact?: IndexFact, head = `<link rel="canonical" href="${url}">`): AuditPage => {
  const p: AuditPage = parsePage(head, url, 200)
  p.extra = { ...p.extra!, inSitemap: true }
  if (fact) p.google = { index: fact, queries: [], siteQueries: [] }
  return p
}
const q = (path: string, impressions: number, over: Partial<QueryFact> = {}): QueryFact =>
  ({ page: `https://a.com${path}`, query: 'thuê mẫu', clicks: 0, impressions, position: 5, syncedAt: T1, ...over })
const withQueries = (...rows: QueryFact[]) => { const p = page(); attachGoogle([p], { index: new Map(), queries: rows }); return p }
const found = (...pages: AuditPage[]) => findIssues(pages).filter(i => GOOGLE.includes(i.code))

describe('not_indexed', () => {
  it('High ở trang chủ, Medium ở trang khác', () => {
    expect(found(page(HOME, index()))).toMatchObject([{ code: 'not_indexed', severity: 'high' }])
    expect(found(page('https://a.com/x', index({ verdict: 'FAIL' })))).toMatchObject([{ code: 'not_indexed', severity: 'medium' }])
  })
  it('không báo: đã index, noindex, ngoài sitemap, chưa có số Google, thiếu dữ kiện', () => {
    for (const verdict of ['PASS', 'PARTIAL']) expect(found(page(HOME, index({ verdict })))).toEqual([])
    expect(found(page(HOME, index(), '<meta name="robots" content="noindex">'))).toEqual([])
    const out = page(HOME, index())
    out.extra!.inSitemap = false
    expect(found(out)).toEqual([])
    expect(found(page())).toEqual([])
    expect(found({ ...page(HOME, index()), extra: undefined })).toEqual([])
  })
  it('địa chỉ vào sitemap dưới 14 ngày không báo; đủ 14 ngày thì báo', () => {
    const at = (sitemapSince: string) => found({ ...page(HOME, index()), sitemapSince })
    expect(at('2026-12-06T00:00:01Z')).toEqual([])
    expect(at('2026-12-06T00:00:00Z')).toHaveLength(1)
    expect(at('2026-12-01T00:00:00Z')).toHaveLength(1)
  })
})

describe('google_canonical_diff', () => {
  const diff = (googleCanonical: string | null, head?: string) =>
    found(page('https://a.com/x', index({ verdict: 'PASS', googleCanonical }), head)).map(i => i.code)
  it('khác địa chỉ thì báo', () => {
    expect(diff('https://a.com/y')).toEqual(['google_canonical_diff'])
    expect(diff('https://www.a.com/x')).toEqual(['google_canonical_diff'])
  })
  it('không báo: giống (kể cả dấu / cuối), thiếu một trong hai phía', () => {
    expect(diff('https://a.com/x/')).toEqual([])
    expect(diff(null)).toEqual([])
    expect(diff('https://a.com/y', '<p></p>')).toEqual([])
  })
})

describe('keyword_cannibal', () => {
  const count = (...rows: QueryFact[]) => found(withQueries(...rows)).length
  it('ngưỡng 20 lượt hiển thị và 20% cho trang thứ hai', () => {
    expect(count(q('/a', 16), q('/b', 4))).toBe(1)
    expect(count(q('/a', 15), q('/b', 4))).toBe(0)
    expect(count(q('/a', 81), q('/b', 19))).toBe(0)
    expect(count(q('/a', 70), q('/b', 30))).toBe(1)
  })
  it('một trang, không dữ liệu, số 0, hay cùng trang khác cách viết thì không báo', () => {
    expect(count(q('/a', 100))).toBe(0)
    expect(count()).toBe(0)
    expect(count(q('/a', 0), q('/b', 0))).toBe(0)
    expect(count(q('/a', 50), q('/a/', 50), q('/a#muc', 50))).toBe(0)
  })
  it('thông báo ghi từ khóa và từng trang; là lỗi chung, phân biệt theo từ khóa', () => {
    const [i] = found(withQueries(q('/a', 30), q('/b', 20)))
    expect(i).toMatchObject({ severity: 'medium', url: HOME, path: '/', subject: 'thuê mẫu' })
    expect(i.message).toContain('/a (30 hiển thị')
    expect(i.message).toContain('/b (20 hiển thị')
  })
  it('vị trí gộp có trọng số theo lượt hiển thị', () => {
    expect(queryShares([q('/a', 90, { position: 1 }), q('/a/', 10, { position: 11 })])[0].pages[0].position).toBe(2)
  })
})

describe('tiến độ: thiếu số liệu mới thì không tính đã sửa', () => {
  const row = (code: string, url = HOME): TrackRow => ({
    code, path: '/', url, severity: 'medium', message: '', current: null, status: 'open', firstSeen: T1, lastSeen: T1,
    fixedAt: null, reopenedAt: null, reopenCount: 0, unseenScans: 0, fixedVia: null, overrideId: null,
  })
  const status = (r: TrackRow, ...pages: AuditPage[]) => {
    const obs: Observed = { okPaths: new Set(['/']), allPaths: new Set(['/']), siteChecked: true, google: googleObserved(pages) }
    return diffIssues([r], findIssues(pages).filter(i => i.code === r.code), obs, T2).rows[0].status
  }
  const fresh = (over: Partial<IndexFact> = {}) => index({ verdict: 'PASS', googleCanonical: HOME, checkedAt: T2, ...over })

  it('index và canonical: chỉ đóng khi Google được hỏi sau lần thấy lỗi', () => {
    for (const code of ['not_indexed', 'google_canonical_diff']) {
      expect(status(row(code), page(HOME, fresh()))).toBe('fixed')
      expect(status(row(code), page(HOME, fresh({ checkedAt: T1 })))).toBe('open')
      expect(status(row(code), page())).toBe('open')
      expect(status(row(code))).toBe('open')
    }
    expect(status(row('google_canonical_diff'), page(HOME, fresh({ googleCanonical: null })))).toBe('open')
  })
  it('không đọc được sitemap thì chưa đóng lỗi chưa index', () => {
    const p = page(HOME, fresh({ verdict: 'NEUTRAL' }))
    p.extra!.inSitemap = false
    expect(status(row('not_indexed'), p)).toBe('open')
  })
  it('tranh từ khóa: cần số mới, từ khóa còn đủ lượt hiển thị và đã hết tranh', () => {
    const r = row('keyword_cannibal', `${HOME}#thuê mẫu`)
    expect(status(r, withQueries(q('/a', 50, { syncedAt: T2 })))).toBe('fixed')
    expect(status(r, withQueries(q('/a', 50)))).toBe('open')
    expect(status(r, withQueries(q('/a', 19, { syncedAt: T2 })))).toBe('open')
    expect(status(r, withQueries())).toBe('open')
  })
  it('không truyền số Google thì giữ mở', () => {
    const obs: Observed = { okPaths: new Set(['/']), allPaths: new Set(['/']), siteChecked: true }
    expect(diffIssues([row('not_indexed')], [], obs, T2).rows[0].status).toBe('open')
  })
})

describe('loadGoogleFacts', () => {
  it('chưa áp migration (đọc lỗi) thì trả rỗng, không ném lỗi', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const chain = { select: () => chain, eq: () => chain, order: () => chain, range: async () => ({ data: null, error: { message: 'relation does not exist' } }) }
    expect((await loadGoogleFacts({ from: () => chain } as unknown as SupabaseClient, 'a.com')).size).toBe(0)
    log.mockRestore()
  })
})
