import { describe, expect, it } from 'vitest'
import { groupByPage } from '../seo/by-page'
import { parsePage } from '../seo/parse'
import { findIssues, type Issue, type IssueCode } from '../seo/rules'
import type { SiteChecks } from '../seo/site-checks'
import { parseView, siteView, viewData, viewHref, type ViewFilter } from '../seo/site-view'
import { fixWayOf, type TrackRow } from '../seo/tracking'

const url = (p: string) => `https://a.com${p}`
const html = '<html><head><title>x</title></head><body><p>chữ riêng của trang</p><img src="/1.jpg"></body></html>'
const pages = [parsePage(html, url('/b'), 200), parsePage('<p>x</p>', url('/a'), 200), parsePage(html, url('/c'), 404)]
const site = {
  origin: 'https://a.com', robots: { status: 404, html: false, bytes: 0, sitemaps: [], blockedGoogle: [], blockedBing: [] }, certs: [], badCanonicals: [],
  http: [{ host: 'a.com', status: 200, location: null, ok: false }],
} as unknown as SiteChecks
const issues = findIssues(pages, site)
const track = (code: string, path: string, status: TrackRow['status']) => ({ code, path, url: url(path), status } as TrackRow)
const tracking = [track('title_length', '/a', 'fixed'), track('title_length', '/b', 'open'), track('robots_invalid', '/', 'reopened')]
const fixableCodes: IssueCode[] = ['title_length', 'desc_missing', 'canonical_missing']
const data = viewData(pages, issues, tracking, fixableCodes)

const SEVS = ['', 'fix', 'high', 'medium'] as const
const WAYS = [null, 1, 2, 3] as const
const combos: ViewFilter[] = [false, true].flatMap(byPage => SEVS.flatMap(sev => WAYS.map(way => ({ byPage, sev, way }))))
const rank = { high: 0, medium: 1, low: 2 }

/** Cách lọc của trang trước khi chuyển xuống trình duyệt, làm chuẩn đối chiếu. */
function expected({ sev, way }: ViewFilter) {
  const base = issues.filter(i => (sev !== 'fix' || fixableCodes.includes(i.code)) && (!way || fixWayOf(i.code) === way))
  const list = sev === 'high' ? base.filter(i => i.severity === 'high') : sev === 'medium' ? base.filter(i => i.severity !== 'high') : base
  const by = new Map<string, Issue[]>()
  for (const i of list) by.set(i.code, [...(by.get(i.code) ?? []), i])
  const worst = (items: Issue[]) => items.map(i => i.severity).sort((a, b) => rank[a] - rank[b])[0]
  const groups = [...by].map(([code, items]) => ({ code, count: items.length, severity: worst(items) }))
    .sort((a, b) => rank[a.severity] - rank[b.severity] || b.count - a.count)
  return { list, groups, paged: groupByPage(pages, list, tracking) }
}

describe('siteView: mọi tổ hợp view, sev, way', () => {
  it('dữ liệu thử đủ để các bộ lọc khác nhau', () => {
    expect(issues.some(i => i.severity === 'high')).toBe(true)
    expect(issues.some(i => i.severity !== 'high')).toBe(true)
    for (const w of [1, 2, 3]) expect(issues.some(i => fixWayOf(i.code) === w)).toBe(true)
  })

  it.each(combos)('view=$byPage sev=$sev way=$way ra đúng số và thứ tự', f => {
    const v = siteView(data, f)
    const e = expected(f)
    expect(v.listCount).toBe(e.list.length)
    expect(v.groups).toEqual(e.groups)
    const rows = e.paged.rows.filter(r => (!f.sev && !f.way) || r.issues.length > 0)
    expect(v.pageRows).toEqual(rows.map(({ issues: own, ...p }) => ({ ...p, count: own.length })))
    expect(v.common.map(i => [i.code, i.message])).toEqual(e.paged.common.map(i => [i.code, i.message]))
    // Số trên các nút không đổi theo bộ lọc.
    expect([v.total, v.high + v.medium, v.fixCount]).toEqual([issues.length, issues.length, issues.filter(i => fixableCodes.includes(i.code)).length])
    for (const w of [1, 2, 3] as const) expect(v.wayCount[w]).toBe(issues.filter(i => fixWayOf(i.code) === w).length)
  })

  it('tiến độ theo loại lỗi lấy từ bảng theo dõi; chưa có bảng thì trống', () => {
    expect(data.progress).toEqual({ title_length: { fixed: 1, open: 1 }, robots_invalid: { fixed: 0, open: 1 } })
    expect(viewData(pages, issues, null, []).progress).toEqual({})
  })
})

describe('địa chỉ và bộ lọc', () => {
  it.each(combos)('view=$byPage sev=$sev way=$way đi và về đúng', f => {
    const href = viewHref('a.com', { byPage: false, sev: '', way: null }, f)
    expect(parseView(new URL(href, 'https://x').searchParams)).toEqual(f)
  })
  it('giữ phần không đổi và đúng thứ tự tham số', () => {
    expect(viewHref('a.com', { byPage: true, sev: 'high', way: 2 }, {})).toBe('/audit/a.com?sev=high&way=2&view=trang')
    expect(viewHref('a.com', { byPage: false, sev: '', way: 2 }, { way: null })).toBe('/audit/a.com')
  })
  it('giá trị lạ coi như không lọc', () => {
    expect(parseView(new URLSearchParams('view=abc&sev=low&way=4'))).toEqual({ byPage: false, sev: '', way: null })
    expect(parseView(new URLSearchParams('sev=HIGH&way=x'))).toEqual({ byPage: false, sev: '', way: null })
  })
})

describe('dữ liệu gửi xuống trình duyệt', () => {
  it('không có chữ của trang, giá trị hiện tại hay địa chỉ đầy đủ', () => {
    const sent = JSON.stringify(data)
    expect(sent).not.toContain('chữ riêng của trang')
    expect(sent).not.toMatch(/"(textSample|current|url|h1|jsonld)"/)
    for (const i of data.issues) expect(Object.keys(i).sort()).toEqual(['code', 'message', 'path', 'severity'])
    expect(data.issues.find(i => i.code === 'title_length')?.message).toBe('')
  })
})
