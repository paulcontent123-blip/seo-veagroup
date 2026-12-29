import { describe, expect, it } from 'vitest'
import { RULE_CATALOG } from '../seo/catalog'
import type { AuditPage } from '../seo/google-facts'
import { emptyPage, parsePage } from '../seo/parse'
import { findIssues, ISSUE_LABEL } from '../seo/rules'

describe('bảng quy tắc hiển thị khớp luật đang chạy', () => {
  it('đủ mọi loại lỗi, không trùng', () => {
    expect(RULE_CATALOG.map(r => r.code).sort()).toEqual(Object.keys(ISSUE_LABEL).sort())
  })
  it('mức độ trong bảng đúng bằng mức findIssues trả về', () => {
    const dup = '<title>Ngắn</title><meta name="description" content="x"><meta name="robots" content="noindex"><link rel="canonical" href="https://khac.com/"><h1>a</h1><h1>b</h1><img src="a">'
    const pages = [
      parsePage(dup, 'https://a.com/1', 200), parsePage(dup, 'https://a.com/2', 200),
      parsePage('<p>x</p>', 'https://a.com/3', 200), emptyPage('https://a.com/4', 404, null), emptyPage('https://a.com/5', 503, null),
    ]
    const level = new Map(RULE_CATALOG.map(r => [r.code, r.severity]))
    // Ví dụ cho các luật của spec 007.
    const extra = parsePage('<link rel="canonical" href="/khac"><link rel="canonical" href="/x"><meta name="robots" content="nosnippet"><meta name="robots" content="index"><img src="http://a.com/i.png">', 'https://a.com/A_b', 200)
    extra.extra = { ...extra.extra!, finalUrl: 'https://a.com/moi', inSitemap: true }
    pages.push(extra, parsePage('<link rel="canonical" href="https://a.com/hong">', 'https://a.com/', 200))
    pages.push(parsePage('<link rel="canonical" href="https://a.com/ds">', 'https://a.com/ds?page=2', 200))
    pages.at(-1)!.extra!.analytics = false
    for (const n of [1, 2, 3]) pages.push(parsePage('<link rel="canonical" href="https://a.com/">', `https://a.com/con-${n}`, 200))
    // Ví dụ cho các luật của thay đổi 031: hai bài viết cùng chữ, H1 và đường dẫn dài, ảnh đặt tên theo máy.
    const article = `<meta property="og:type" content="article"><h1>${'a'.repeat(61)}</h1><p>${'chữ '.repeat(60)}</p><img src="/IMG_1.jpg">`
    for (const n of [1, 2]) pages.push(parsePage(article, `https://a.com/${'d'.repeat(70)}${n}`, 200))
    // Ví dụ cho các luật từ số liệu Google (thay đổi 032): trang chủ chưa index, Google chọn canonical khác, hai trang tranh từ khóa.
    const home: AuditPage = parsePage('<link rel="canonical" href="https://a.com/">', 'https://a.com/', 200)
    home.extra = { ...home.extra!, inSitemap: true }
    const q = (page: string) => ({ page, query: 'k', clicks: 1, impressions: 10, position: 3, syncedAt: '2026-12-20T00:00:00Z' })
    home.google = {
      index: { verdict: 'NEUTRAL', coverageState: null, googleCanonical: 'https://a.com/khac', userCanonical: null, lastCrawlTime: null, checkedAt: '2026-12-20T00:00:00Z' },
      queries: [], siteQueries: [q('https://a.com/x'), q('https://a.com/y')],
    }
    pages.push(home)
    // Ví dụ cho các luật tốc độ (035): hai lần đo cách một ngày cùng vượt ngưỡng nặng, có ảnh trên 100 KB.
    const slow: AuditPage = parsePage('<p>x</p>', 'https://a.com/cham', 200)
    slow.speed = ['2026-12-21T00:00:00Z', '2026-12-20T00:00:00Z'].map(testedAt => ({
      url: slow.url, testedAt, performance: 20, lcpMs: 6000, cls: 0.5, images: [{ url: 'https://a.com/to.jpg', bytes: 200_000 }], tips: [], field: null, error: null,
    }))
    pages.push(slow)
    const robots = { status: 200, html: false, bytes: 10, sitemaps: [], blockedGoogle: ['/'], blockedBing: ['/'] }
    const base = { origin: 'https://a.com', certs: [], http: [], badCanonicals: [] }
    const found = [
      ...findIssues(pages, {
        ...base, robots, missingStatus: 200, otherHost: { host: 'www.a.com', status: 200 },
        disguise: { userUrl: 'https://a.com/', botUrl: 'https://a.com/spam', userTitle: 'A', botTitle: 'Casino', botOnlyHosts: [] },
        foreign: { robots: ['http://localhost:3000/sitemap.xml'], sitemap: ['http://localhost:3000/'], sitemapCount: 1 },
        certs: [{ host: 'a.com', error: 'X', daysLeft: 90 }, { host: 'www.a.com', error: null, daysLeft: 10 }],
        http: [{ host: 'a.com', status: 200, location: null, ok: false }],
        badCanonicals: [{ target: 'https://a.com/hong', reason: 'trả mã 404' }],
      }),
      ...findIssues([], { ...base, robots: { ...robots, status: 503 } }),
      ...findIssues([], { ...base, robots: { ...robots, status: 404 } }),
    ]
    for (const i of found) expect(`${i.code}:${i.severity}`).toBe(`${i.code}:${level.get(i.code)}`)
    expect(new Set(found.map(i => i.code)).size).toBe(RULE_CATALOG.length)   // ví dụ phủ hết mọi luật
  })
})
