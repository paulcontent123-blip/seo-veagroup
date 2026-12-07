import { describe, expect, it } from 'vitest'
import { crawlSite, parseRobots, robotsAllows } from '../seo/crawl'
import { checkHttpRedirect } from '../seo/site-checks'
import { findIssues } from '../seo/rules'

const html = (head: string) => `<html lang="vi"><head><meta name="viewport" content="width=device-width, initial-scale=1">${head}</head><body></body></html>`
const res = (body: string, status = 200, headers: Record<string, string> = {}) =>
  new Response(body, { status, headers: { 'content-type': 'text/html', ...headers } })

const site = (routes: Record<string, () => Response>) =>
  (async (u: URL | string) => routes[String(u)]?.() ?? res('x', 404)) as typeof fetch

describe('robots.txt theo từng bot', () => {
  const txt = 'User-agent: *\nDisallow: /\n\nUser-agent: Googlebot\nDisallow: /rieng'
  it('có nhóm riêng thì không áp nhóm *', () => {
    expect(robotsAllows(parseRobots(txt, 'Googlebot'), '/')).toBe(true)
    expect(robotsAllows(parseRobots(txt, 'Googlebot'), '/rieng')).toBe(false)
    expect(robotsAllows(parseRobots(txt, 'Bingbot'), '/')).toBe(false)
  })
})

describe('http chuyển sang https', () => {
  const to = (status: number, location: string) => checkHttpRedirect('www.a.com', 'a.com', (async () => res('', status, { location })) as typeof fetch)
  it('chỉ đạt khi 301/308 một bước tới host chính', async () => {
    expect((await to(301, 'https://a.com/'))!.ok).toBe(true)
    expect((await to(302, 'https://a.com/'))!.ok).toBe(false)
    expect((await to(301, 'https://www.a.com/'))!.ok).toBe(false)
  })
  it('máy chủ trả lỗi thì không kết luận', async () => {
    expect(await checkHttpRedirect('a.com', 'a.com', (async () => res('', 403)) as typeof fetch)).toBeNull()
  })
})

describe('quét kèm kiểm tra cấp website', () => {
  it('bắt canonical trỏ vào 404, URL sitemap chuyển hướng, chứng chỉ sắp hết hạn', async () => {
    const fetchImpl = site({
      'https://a.com/': () => res(html('<link rel="canonical" href="https://a.com/">')),
      'https://a.com/robots.txt': () => res('User-agent: *\nAllow: /\nSitemap: https://a.com/sitemap.xml', 200, { 'content-type': 'text/plain' }),
      'https://a.com/sitemap.xml': () => res('<urlset><url><loc>https://a.com/cu</loc></url></urlset>'),
      'https://a.com/cu': () => res('', 301, { location: 'https://a.com/moi' }),
      'https://a.com/moi': () => res(html('<link rel="canonical" href="https://a.com/mat">')),
      'http://a.com/': () => res('', 301, { location: 'https://a.com/' }),
      'https://www.a.com/': () => res('', 301, { location: 'https://a.com/' }),
    })
    const r = await crawlSite({ base: new URL('https://a.com') }, {
      fetchImpl, certCheck: async host => (host === 'a.com' ? { host, error: null, daysLeft: 3 } : null),
    })
    const codes = findIssues(r.pages, r.site).map(i => i.code)
    expect(codes).toEqual(expect.arrayContaining(['sitemap_redirect', 'canonical_target_bad', 'canonical_not_self', 'ssl_invalid']))
    for (const c of ['robots_blocks', 'robots_no_sitemap', 'http_redirect', 'viewport_missing', 'lang_missing', 'soft_404', 'host_duplicate']) expect(codes).not.toContain(c)
  })
})
