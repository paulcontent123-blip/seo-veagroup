import { describe, expect, it } from 'vitest'
import { AUTO_CODES } from '../seo/auto'
import { ISSUE_LABEL, type Issue, type IssueCode } from '../seo/rules'
import type { SiteChecks } from '../seo/site-checks'
import { attributeFixes, diffIssues, fixWayOf, googleReread, percentFixed, siteKnownFor, summarize, type Observed, type TrackRow } from '../seo/tracking'

const T1 = '2026-12-20T05:00:00Z'
const T2 = '2026-12-23T05:00:00Z'
const T3 = '2026-12-26T05:00:00Z'

const issue = (code: IssueCode, path: string, severity: Issue['severity'] = 'medium'): Issue =>
  ({ code, severity, url: `https://x.test${path}`, path, message: `${code} ${path}`, current: null })
const seen = (...paths: string[]): Observed => ({ okPaths: new Set(paths), allPaths: new Set(paths), siteChecked: true })
const row = (over: Partial<TrackRow> & Pick<TrackRow, 'code' | 'path'>): TrackRow => ({
  url: `https://x.test${over.path}`, severity: 'medium', message: '', current: null, status: 'open', firstSeen: T1, lastSeen: T1, fixedAt: null, reopenedAt: null,
  reopenCount: 0, unseenScans: 0, fixedVia: null, overrideId: null, ...over,
})
const find = (rows: TrackRow[], code: string, path: string) => rows.find(r => r.code === code && r.path === path)

describe('diffIssues: đối chiếu lỗi hai lần quét', () => {
  it('lỗi chưa có trong bảng thì thêm mới ở trạng thái open', () => {
    const { rows } = diffIssues([], [issue('title_missing', '/a', 'high')], seen('/a'), T1)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ status: 'open', firstSeen: T1, lastSeen: T1, severity: 'high', reopenCount: 0 })
  })

  it('lỗi vẫn còn thì chỉ cập nhật lần cuối thấy, giữ lần đầu thấy', () => {
    const prev = [row({ code: 'title_missing', path: '/a' })]
    const { rows, newlyFixed } = diffIssues(prev, [issue('title_missing', '/a')], seen('/a'), T2)
    expect(rows[0]).toMatchObject({ status: 'open', firstSeen: T1, lastSeen: T2 })
    expect(newlyFixed).toHaveLength(0)
  })

  it('lỗi hết và trang vẫn được quét thì đã sửa', () => {
    const prev = [row({ code: 'title_missing', path: '/a', lastSeen: T1 })]
    const { rows, newlyFixed } = diffIssues(prev, [], seen('/a'), T2)
    expect(rows[0]).toMatchObject({ status: 'fixed', fixedAt: T2, fixedVia: 'ngoai' })
    expect(newlyFixed).toHaveLength(1)
  })

  it('lỗi hết nhưng trang không được quét lượt này thì KHÔNG tính đã sửa, chỉ đếm chưa thấy lại', () => {
    const prev = [row({ code: 'title_missing', path: '/a' })]
    const { rows, newlyFixed } = diffIssues(prev, [], seen('/b'), T2)
    expect(rows[0]).toMatchObject({ status: 'open', unseenScans: 1 })
    expect(newlyFixed).toHaveLength(0)
    const again = diffIssues(rows, [], seen('/b'), T3)
    expect(again.rows[0].unseenScans).toBe(2)
  })

  it('trang đang lỗi (không đọc được) thì các lỗi khác của trang đó không được coi là đã sửa', () => {
    const prev = [row({ code: 'title_missing', path: '/a' }), row({ code: 'http_error', path: '/a', severity: 'high' })]
    const obs: Observed = { okPaths: new Set(), allPaths: new Set(['/a']), siteChecked: true }
    const { rows } = diffIssues(prev, [issue('http_error', '/a', 'high')], obs, T2)
    expect(find(rows, 'title_missing', '/a')).toMatchObject({ status: 'open', unseenScans: 1 })
    expect(find(rows, 'http_error', '/a')).toMatchObject({ status: 'open' })
  })

  it('lỗi "trang lỗi" hết khi trang được quét và đọc bình thường', () => {
    const prev = [row({ code: 'http_error', path: '/a', severity: 'high' })]
    const { rows } = diffIssues(prev, [], seen('/a'), T2)
    expect(rows[0].status).toBe('fixed')
  })

  it('lỗi cấp web (robots, sitemap) tính theo kiểm tra cấp web, không theo trang', () => {
    const prev = [row({ code: 'robots_no_sitemap', path: '/robots.txt', severity: 'medium' })]
    expect(diffIssues(prev, [], seen('/a'), T2).rows[0].status).toBe('fixed')
    const off: Observed = { okPaths: new Set(['/a']), allPaths: new Set(['/a']), siteChecked: false }
    expect(diffIssues(prev, [], off, T2).rows[0]).toMatchObject({ status: 'open', unseenScans: 1 })
  })

  it('lỗi đã sửa mà xuất hiện lại thì chuyển reopened, tăng bộ đếm, xóa dấu đã sửa', () => {
    const prev = [row({ code: 'title_missing', path: '/a', status: 'fixed', fixedAt: T2, fixedVia: 'dashboard', overrideId: 'ov1' })]
    const { rows } = diffIssues(prev, [issue('title_missing', '/a')], seen('/a'), T3)
    expect(rows[0]).toMatchObject({ status: 'reopened', reopenedAt: T3, reopenCount: 1, fixedAt: null, fixedVia: null, overrideId: null })
  })

  it('lỗi quay lại rồi lại hết thì đã sửa lần nữa, nhớ số lần quay lại', () => {
    const prev = [row({ code: 'title_missing', path: '/a', status: 'reopened', reopenCount: 1, reopenedAt: T2, lastSeen: T2 })]
    const { rows } = diffIssues(prev, [], seen('/a'), T3)
    expect(rows[0]).toMatchObject({ status: 'fixed', reopenCount: 1 })
  })

  it('dòng đã sửa không bị đổi khi lượt sau lỗi vẫn không có', () => {
    const prev = [row({ code: 'title_missing', path: '/a', status: 'fixed', fixedAt: T2 })]
    const { rows } = diffIssues(prev, [], seen('/a'), T3)
    expect(rows).toHaveLength(0)
  })

  it('hai lỗi trùng loại và cùng URL chỉ ghi một dòng', () => {
    const { rows } = diffIssues([], [issue('img_alt', '/a'), issue('img_alt', '/a')], seen('/a'), T1)
    expect(rows).toHaveLength(1)
  })

  it('cùng loại lỗi và cùng URL nhưng khác định danh (host) là hai lỗi riêng, như http và http://www ở web thật', () => {
    const a = { ...issue('http_redirect', '/'), subject: 'x.test' }
    const b = { ...issue('http_redirect', '/'), subject: 'www.x.test' }
    const first = diffIssues([], [a, b], seen('/'), T1).rows
    expect(first).toHaveLength(2)
    const next = diffIssues(first, [a], seen('/'), T2)
    expect(next.rows.filter(r => r.status === 'fixed')).toHaveLength(1)
    expect(next.rows.filter(r => r.status === 'open')).toHaveLength(1)
  })

  it('cùng loại lỗi, cùng đường dẫn nhưng khác URL là hai lỗi riêng (http và http://www cùng trỏ về "/")', () => {
    const a = { ...issue('http_redirect', '/'), url: 'http://x.test/' }
    const b = { ...issue('http_redirect', '/'), url: 'http://www.x.test/' }
    const first = diffIssues([], [a, b], seen('/'), T1).rows
    expect(first).toHaveLength(2)
    const next = diffIssues(first, [a], seen('/'), T2)
    expect(next.rows.filter(r => r.status === 'fixed').map(r => r.url)).toEqual(['http://www.x.test/'])
    expect(next.rows.filter(r => r.status === 'open')).toHaveLength(1)
  })
})

describe('attributeFixes: sửa bằng dashboard hay ngoài', () => {
  const fixed = row({ code: 'title_length', path: '/a', status: 'fixed', fixedAt: T3, lastSeen: T2, fixedVia: 'ngoai' })
  it('có bản sửa đúng trang, đúng trường, áp sau lần cuối còn thấy lỗi thì ghi dashboard', () => {
    const [r] = attributeFixes([fixed], [{ id: 'ov1', path: '/a', field: 'title', appliedAt: '2026-12-24T01:00:00Z' }])
    expect(r).toMatchObject({ fixedVia: 'dashboard', overrideId: 'ov1' })
  })
  it('bản sửa của trường khác hoặc trang khác thì vẫn là ngoài dashboard', () => {
    const out = attributeFixes([fixed], [
      { id: 'a', path: '/a', field: 'description', appliedAt: '2026-12-24T01:00:00Z' },
      { id: 'b', path: '/b', field: 'title', appliedAt: '2026-12-24T01:00:00Z' },
    ])
    expect(out[0].fixedVia).toBe('ngoai')
  })
  it('đồng hồ máy nhanh hơn database, hoặc web nhớ tạm nên lần quét trước còn thấy lỗi: vẫn là sửa bằng dashboard', () => {
    const before = new Date(Date.parse(fixed.lastSeen) - 5000).toISOString()
    expect(attributeFixes([fixed], [{ id: 'ov1', path: '/a', field: 'title', appliedAt: before }])[0]).toMatchObject({ fixedVia: 'dashboard', overrideId: 'ov1' })
  })
  it('lỗi không sửa được từ dashboard (H1) luôn là ngoài dashboard', () => {
    const h1 = row({ code: 'h1_missing', path: '/a', status: 'fixed', fixedAt: T3, lastSeen: T2, fixedVia: 'ngoai' })
    expect(attributeFixes([h1], [{ id: 'x', path: '/a', field: 'title', appliedAt: T3 }])[0].fixedVia).toBe('ngoai')
  })
})

describe('fixWayOf: phân lỗi vào 3 cách sửa', () => {
  it('mọi loại lỗi đều có cách sửa 1, 2 hoặc 3', () => {
    for (const code of Object.keys(ISSUE_LABEL)) expect([1, 2, 3]).toContain(fixWayOf(code))
  })
  it('cách 1 đúng bằng nhóm Tự sửa', () => {
    const one = Object.keys(ISSUE_LABEL).filter(c => fixWayOf(c) === 1).sort()
    expect(one).toEqual([...AUTO_CODES].sort())
  })
  it('tiêu đề, mô tả, noindex là cách 2; H1, ảnh, robots là cách 3', () => {
    for (const c of ['title_missing', 'desc_length', 'noindex', 'canonical_other_host']) expect(fixWayOf(c)).toBe(2)
    for (const c of ['h1_missing', 'img_alt', 'robots_blocks', 'jsonld_missing', 'not_indexed', 'google_canonical_diff', 'keyword_cannibal', 'speed_lcp', 'speed_cls', 'image_heavy']) expect(fixWayOf(c)).toBe(3)
  })
})

describe('googleReread: Google đã đọc lại chưa', () => {
  const fixed = { code: 'title_missing', status: 'fixed' as const, fixedAt: T2 }
  it('đọc sau lúc sửa thì có ngày; đọc trước, đúng lúc hoặc chưa đọc thì còn chờ', () => {
    expect(googleReread(fixed, T3)).toEqual({ readAt: T3 })
    for (const at of [T1, T2, null, undefined]) expect(googleReread(fixed, at)).toEqual({ readAt: null })
  })
  it('lỗi còn mở hoặc lỗi chung của web thì không áp dụng', () => {
    expect(googleReread({ ...fixed, status: 'open', fixedAt: null }, T3)).toBeNull()
    expect(googleReread({ ...fixed, code: 'ssl_invalid' }, T3)).toBeNull()
  })
})

describe('summarize và percentFixed', () => {
  it('đếm đã sửa, còn mở, quay lại và riêng mức High', () => {
    const p = summarize([
      { status: 'fixed', severity: 'high' }, { status: 'fixed', severity: 'medium' }, { status: 'open', severity: 'high' },
      { status: 'reopened', severity: 'medium' }, { status: 'open', severity: 'low' },
    ])
    expect(p).toEqual({ fixed: 2, open: 3, reopened: 1, highFixed: 1, highOpen: 1 })
  })
  it('tỷ lệ: 9 đã sửa trên 1 còn mở là 90%; chưa có lỗi nào thì không có tỷ lệ', () => {
    expect(percentFixed(9, 1)).toBe(90)
    expect(percentFixed(0, 0)).toBeNull()
  })
})

describe('siteKnownFor: kiểm tra cấp web hỏng thì không kết luận đã sửa', () => {
  const full = {
    origin: 'https://x.test', robots: { status: 200 }, certs: [{ host: 'x.test' }], http: [{ host: 'x.test', ok: true }],
    badCanonicals: [], missingStatus: 404, foreign: { robots: [], sitemap: [], sitemapCount: 0 }, disguise: {}, otherHost: { host: 'www.x.test', status: 301 },
  } as unknown as SiteChecks

  it('mọi phép kiểm tra có dữ liệu thì mọi loại lỗi cấp web đều đáng tin', () => {
    const known = siteKnownFor(full)
    for (const c of ['robots_blocks', 'robots_no_sitemap', 'ssl_invalid', 'http_redirect', 'soft_404', 'host_duplicate', 'bot_redirect', 'sitemap_wrong_host']) expect(known(c), c).toBe(true)
  })
  it('không tải được robots.txt thì các lỗi về robots chưa kết luận được, lỗi SSL vẫn kết luận được', () => {
    const known = siteKnownFor({ ...full, robots: { status: null } } as unknown as SiteChecks)
    expect(known('robots_no_sitemap')).toBe(false)
    expect(known('robots_blocks')).toBe(false)
    expect(known('ssl_invalid')).toBe(true)
  })
  it('phép kiểm tra không có dữ liệu (không đọc được host còn lại, không có chứng chỉ) thì chưa kết luận', () => {
    const known = siteKnownFor({ ...full, otherHost: null, certs: [], http: [], missingStatus: null } as unknown as SiteChecks)
    for (const c of ['host_duplicate', 'ssl_expiring', 'http_redirect', 'soft_404']) expect(known(c), c).toBe(false)
  })
  it('diffIssues: lỗi robots biến mất khi không đọc được robots.txt thì giữ mở, không tính đã sửa', () => {
    const prev = [row({ code: 'robots_no_sitemap', path: '/robots.txt' })]
    const known = siteKnownFor({ ...full, robots: { status: null } } as unknown as SiteChecks)
    const { rows } = diffIssues(prev, [], { okPaths: new Set(), allPaths: new Set(), siteChecked: known }, T2)
    expect(rows[0]).toMatchObject({ status: 'open', unseenScans: 1 })
  })
})
