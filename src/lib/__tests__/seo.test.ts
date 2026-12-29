import { describe, expect, it } from 'vitest'
import { allowedUrl, crawlSite, parseRobots, parseSitemap, robotsAllows, type Target } from '../seo/crawl'
import { emptyPage, parsePage } from '../seo/parse'
import { DESC_MAX, DESC_MIN, findIssues, TITLE_MAX, TITLE_MIN } from '../seo/rules'
import { suggestDescription, suggestTitle } from '../seo/suggest'

const good = `<!doctype html><html lang="vi"><head>
<script async src="https://www.googletagmanager.com/gtag/js?id=G-ABCDE12345"></script>
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Tra cứu mã số thuế nhanh và chính xác</title>
<meta name="description" content="Hướng dẫn tra cứu mã số thuế cá nhân và doanh nghiệp nhanh, đúng quy định hiện hành.">
<link rel="canonical" href="/tra-cuu">
<meta property="og:title" content="x"><meta property="og:image" content="/a.png">
<script type="application/ld+json">{"@graph":[{"@type":"Organization"},{"@type":["Product","FAQPage"]}]}</script>
</head><body><h1>Tra cứu mã số thuế</h1><a href="/bang-gia">Bảng giá</a><p>Đoạn văn đầu tiên đủ dài để làm nguyên liệu gợi ý mô tả trang này.</p><p>${'Nội dung trang thường. '.repeat(15)}</p><img src="a" alt=""><img src="b" alt="b"></body></html>`

describe('parsePage', () => {
  it('đọc đúng các trường; canonical tương đối thành tuyệt đối; alt rỗng vẫn tính là có', () => {
    const p = parsePage(good, 'https://a.com/tra-cuu', 200)
    expect(p.title).toBe('Tra cứu mã số thuế nhanh và chính xác')
    expect(p.h1).toEqual(['Tra cứu mã số thuế'])
    expect(p.canonical).toBe('https://a.com/tra-cuu')
    expect([...p.jsonld].sort()).toEqual(['FAQPage', 'Organization', 'Product'])
    expect([p.images, p.imagesNoAlt]).toEqual([2, 0])
    expect(findIssues([p]).map(i => i.code)).toEqual(['canonical_not_https'])
  })
  it('<br> trong H1 được đổi thành khoảng trắng, không dính chữ', () => {
    const p = parsePage('<h1>Tìm việc <em>công nhân</em><br/>gần nhà</h1>', 'https://a.com/', 200)
    expect(p.h1).toEqual(['Tìm việc công nhân gần nhà'])
  })
  it('JSON-LD hỏng không làm lỗi; X-Robots-Tag noindex được tính', () => {
    const p = parsePage('<title>t</title><script type="application/ld+json">{bad</script>', 'https://a.com/', 200, 'noindex')
    expect(p.jsonld).toEqual([])
    expect(findIssues([p]).map(i => i.code)).toContain('noindex')
  })
})

describe('findIssues', () => {
  it('trang lỗi chỉ báo http_error', () => {
    expect(findIssues([emptyPage('https://a.com/x', 404, null)]).map(i => i.code)).toEqual(['http_error'])
    expect(findIssues([emptyPage('https://a.com/x', null, 'timeout')])[0].message).toMatch(/timeout/)
  })
  it('thiếu tiêu đề, mô tả, H1, canonical', () => {
    const codes = findIssues([parsePage('<html><body></body></html>', 'https://a.com/', 200)]).map(i => i.code)
    expect(codes).toEqual(expect.arrayContaining(['title_missing', 'desc_missing', 'h1_missing', 'canonical_missing', 'og_missing', 'jsonld_missing']))
  })
  it('trùng tiêu đề (không phân biệt hoa thường) và độ dài', () => {
    const mk = (u: string, t: string) => parsePage(`<title>${t}</title>`, u, 200)
    const issues = findIssues([mk('https://a.com/1', 'Giống Nhau Hoàn Toàn Nhé'), mk('https://a.com/2', 'giống nhau hoàn toàn nhé'), mk('https://a.com/3', 'ngắn')])
    expect(issues.filter(i => i.code === 'title_duplicate')).toHaveLength(2)
    expect(issues.filter(i => i.code === 'title_length').map(i => i.path)).toEqual(['/3'])
  })
  it('canonical sang domain khác bị báo; www cùng domain thì không', () => {
    const mk = (c: string) => findIssues([parsePage(good.replace('href="/tra-cuu"', `href="${c}"`), 'https://a.com/tra-cuu', 200)]).map(i => i.code)
    expect(mk('https://khac.com/x')).toContain('canonical_other_host')
    expect(mk('https://www.a.com/tra-cuu')).not.toContain('canonical_other_host')
  })
  it('lỗi mức cao đứng trước', () => {
    const issues = findIssues([parsePage('<html></html>', 'https://a.com/', 200)])
    expect(issues[0].severity).toBe('high')
    expect(issues.at(-1)!.severity).toBe('low')
  })
})

describe('gợi ý', () => {
  it('nằm trong giới hạn độ dài và không cắt giữa từ', () => {
    const long = 'Dịch vụ đăng ký giấy phép kinh doanh trọn gói dành cho doanh nghiệp vừa và nhỏ tại khu vực phía Nam'
    const t = suggestTitle({ h1: [long], title: null, path: '/x' }, 'VEA')
    expect(t.length).toBeLessThanOrEqual(TITLE_MAX)
    expect(long.startsWith(t)).toBe(true)
    expect(long[t.length]).toBe(' ')
    expect(suggestDescription({ textSample: `${long} ${long}`, h1: [], title: null, path: '/x' }, 'VEA').length).toBeLessThanOrEqual(DESC_MAX)
  })
  it('thiếu nguyên liệu vẫn đủ độ dài tối thiểu, lấy từ đường dẫn', () => {
    expect(suggestTitle({ h1: [], title: null, path: '/bang-gia' }, 'VEA').length).toBeGreaterThanOrEqual(TITLE_MIN)
    expect(suggestDescription({ textSample: '', h1: [], title: null, path: '/bang-gia' }, 'VEA').length).toBeGreaterThanOrEqual(DESC_MIN)
  })
})

const T: Target = { base: new URL('https://a.com') }

describe('an toàn khi quét', () => {
  it('chỉ đúng domain (kể cả www), chỉ https, chặn IP, localhost, cổng lạ, userinfo', () => {
    const ok = (u: string) => allowedUrl(new URL(u), T)
    expect(ok('https://a.com/x')).toBe(true)
    expect(ok('https://www.a.com/x')).toBe(true)
    for (const u of ['http://a.com/', 'https://b.com/', 'https://a.com.evil.com/', 'https://sub.a.com/', 'https://127.0.0.1/', 'https://[::1]/',
      'https://localhost/', 'https://a.com:8443/', 'https://user:pw@a.com/']) expect(ok(u), u).toBe(false)
  })
  it('site mẫu (trusted) chỉ cùng origin', () => {
    const t: Target = { base: new URL('http://localhost:3000'), trusted: true }
    expect(allowedUrl(new URL('http://localhost:3000/demo-site'), t)).toBe(true)
    expect(allowedUrl(new URL('http://localhost:5432/'), t)).toBe(false)
    expect(allowedUrl(new URL('http://169.254.169.254/'), t)).toBe(false)
  })
})

describe('robots và sitemap', () => {
  const r = parseRobots('User-agent: Googlebot\nDisallow: /g\n\nUser-agent: *\nDisallow: /admin\nAllow: /admin/public\nDisallow: /*.php$\nSitemap: https://a.com/s.xml')
  it('luật khớp dài nhất, chỉ nhóm áp cho mình', () => {
    expect(robotsAllows(r, '/admin/x')).toBe(false)
    expect(robotsAllows(r, '/admin/public/1')).toBe(true)
    expect(robotsAllows(r, '/g')).toBe(true)
    expect(robotsAllows(r, '/a.php')).toBe(false)
    expect(robotsAllows(r, '/a.php/x')).toBe(true)
    expect(r.sitemaps).toEqual(['https://a.com/s.xml'])
  })
  it('sitemap thường và sitemap index', () => {
    expect(parseSitemap('<urlset><url><loc>https://a.com/1</loc></url></urlset>').pages).toEqual(['https://a.com/1'])
    expect(parseSitemap('<sitemapindex><sitemap><loc>https://a.com/s2.xml</loc></sitemap></sitemapindex>').children).toEqual(['https://a.com/s2.xml'])
  })
})

describe('crawlSite', () => {
  const site: Record<string, [number, string, string]> = {
    '/': [200, good, 'text/html'],
    '/robots.txt': [200, 'User-agent: *\nDisallow: /kin', 'text/plain'],
    '/sitemap.xml': [200, '<urlset>' + ['https://a.com/', 'https://a.com/p1', 'https://a.com/kin', 'https://b.com/ngoai', 'https://a.com/anh.jpg', 'https://a.com/mat']
      .map(u => `<url><loc>${u}</loc></url>`).join('') + '</urlset>', 'application/xml'],
    '/p1': [200, good, 'text/html'],
  }
  const seen: string[] = []
  const fetchImpl = (async (input: RequestInfo | URL) => {
    const u = new URL(String(input))
    seen.push(u.href)
    const [status, body, type] = site[u.pathname] ?? [404, 'x', 'text/html']
    return new Response(body, { status, headers: { 'content-type': type } })
  }) as typeof fetch

  it('trang chủ đầu tiên, tôn trọng robots, không ra ngoài domain, bỏ tệp ảnh, ghi trang lỗi', async () => {
    const r = await crawlSite(T, { fetchImpl })
    expect(r.pages.map(p => p.path)).toEqual(['/', '/p1', '/mat'])
    expect(r.pages[2].status).toBe(404)
    expect(r.usedSitemap).toBe(true)
    expect(seen.some(u => u.includes('b.com') || u.endsWith('.jpg') || u.endsWith('/kin'))).toBe(false)
  })
  it('trang chủ không tới được thì ném lỗi rõ ràng', async () => {
    const dead = (async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } }) }) as typeof fetch
    await expect(crawlSite(T, { fetchImpl: dead })).rejects.toThrow(/ENOTFOUND/)
  })
  it('chuyển hướng ra địa chỉ nội bộ bị chặn', async () => {
    const evil = (async () => new Response(null, { status: 302, headers: { location: 'https://127.0.0.1/' } })) as typeof fetch
    await expect(crawlSite(T, { fetchImpl: evil })).rejects.toThrow(/không được phép/)
  })
})
