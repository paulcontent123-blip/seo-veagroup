import { describe, expect, it } from 'vitest'
import { emptyPage, isBadImageName, parsePage, type PageData } from '../seo/parse'
import { findIssues, type IssueCode } from '../seo/rules'

const NEW: IssueCode[] = ['content_duplicate', 'content_empty', 'h1_length', 'url_long', 'image_name', 'article_short', 'article_headings', 'article_images', 'breadcrumb_missing']
const ARTICLE_META = '<meta property="og:type" content="article">'
const words = (n: number, w = 'chữ') => `<p>${Array(n).fill(w).join(' ')}</p>`
const page = (body: string, url = 'https://a.com/bai', head = '') => parsePage(`<html><head>${head}</head><body>${body}</body></html>`, url, 200)
const codes = (pages: PageData[]) => findIssues(pages).map(i => i.code).filter(c => NEW.includes(c) || c === 'url_format')
const has = (p: PageData, code: IssueCode) => codes([p]).includes(code)

describe('đếm chữ trong thân trang', () => {
  it('bỏ menu, đầu trang, chân trang, mã và title nằm trong body', () => {
    const p = page(`<header>đầu trang</header><nav>menu</nav><title>tiêu đề</title><script>var a = 1</script>${words(5)}<footer>chân trang</footer>`)
    expect(p.extra!.words).toBe(5)
  })
  it('giữ header nằm trong bài viết', () => {
    expect(page('<article><header><h1>hai chữ</h1></header></article>').extra!.words).toBe(2)
  })
  it('chữ của hai khối liền nhau không dính làm một', () => {
    expect(page('<div>một</div><div>hai</div><a href="/x">ba</a><a href="/y">bốn</a>').extra!.words).toBe(4)
  })
  it('Next.js đẩy nội dung vào khối ẩn ngoài main vẫn đếm đủ', () => {
    expect(page(`<main><template id="B:0"></template></main><div hidden id="S:0">${words(60)}</div>`).extra!.words).toBe(60)
  })
  it('trang rỗng là 0 từ', () => {
    expect(parsePage('', 'https://a.com/x', 200).extra!.words).toBe(0)
  })
  it('các số đo cũ không đổi vì việc bỏ thẻ', () => {
    const p = page('<header><h1>Tên</h1><img src="logo.png"></header>')
    expect([p.h1, p.images, p.imagesNoAlt]).toEqual([['Tên'], 1, 1])
  })
})

describe('content_empty và content_duplicate', () => {
  it('dưới 50 từ mới báo rỗng', () => {
    expect(has(page(words(49)), 'content_empty')).toBe(true)
    expect(has(page(words(50)), 'content_empty')).toBe(false)
    expect(has(page(''), 'content_empty')).toBe(true)
  })
  it('trang noindex không báo rỗng', () => {
    expect(has(page('', 'https://a.com/x', '<meta name="robots" content="noindex">'), 'content_empty')).toBe(false)
  })
  const two = (n: number) => [page(`<nav>A</nav>${words(n)}`, 'https://a.com/1'), page(`<nav>B khác</nav>${words(n)}`, 'https://a.com/2')]
  it('cùng chữ khác menu từ 50 từ thì báo cả hai', () => {
    expect(codes(two(50)).filter(c => c === 'content_duplicate')).toHaveLength(2)
  })
  it('dưới 50 từ chỉ báo rỗng, không báo trùng', () => {
    expect(codes(two(49))).toEqual(['content_empty', 'content_empty'])
    expect(codes(two(0))).toEqual(['content_empty', 'content_empty'])
  })
  it('khác một từ, khác web, hoặc trang lỗi thì không báo', () => {
    expect(codes([page(words(60), 'https://a.com/1'), page(words(61), 'https://a.com/2')])).not.toContain('content_duplicate')
    expect(codes([page(words(60), 'https://a.com/1'), page(words(60), 'https://b.com/1')])).not.toContain('content_duplicate')
    const broken = { ...page(words(60), 'https://a.com/2'), status: 404 }
    expect(codes([page(words(60), 'https://a.com/1'), broken])).not.toContain('content_duplicate')
  })
  it('hai địa chỉ chuyển hướng về cùng một trang không tính là trùng', () => {
    const pages = [page(words(60), 'https://a.com/cu'), page(words(60), 'https://a.com/moi')]
    pages[0].extra!.finalUrl = 'https://a.com/moi'
    expect(codes(pages)).not.toContain('content_duplicate')
  })
})

describe('h1_length, url_long, url_format', () => {
  it('H1 trên 60 ký tự mới báo', () => {
    expect(has(page(`<h1>${'a'.repeat(60)}</h1>`), 'h1_length')).toBe(false)
    expect(has(page(`<h1>${'a'.repeat(61)}</h1>`), 'h1_length')).toBe(true)
  })
  it('đường dẫn trên 70 ký tự mới báo, không tính tham số, tính sau khi giải mã', () => {
    const at = (path: string) => page('', `https://ten-mien-rat-dai.com${path}`)
    expect(has(at(`/${'a'.repeat(69)}`), 'url_long')).toBe(false)
    expect(has(at(`/${'a'.repeat(70)}`), 'url_long')).toBe(true)
    expect(has(at(`/a?q=${'b'.repeat(100)}`), 'url_long')).toBe(false)
    expect(has(at(`/${encodeURIComponent('ă').repeat(30)}`), 'url_long')).toBe(false)
  })
  it.each(['/a--b', '/abc-', '/abc-/', '/luật-sư', '/%C4%91at', '/A', '/a_b'])('đường dẫn chưa chuẩn: %s', path => {
    expect(has(page('', `https://a.com${path}`), 'url_format')).toBe(true)
  })
  it.each(['/', '/abc-def', '/abc/', '/a?x=A--_', '/%E3%81%8C'])('đường dẫn ổn: %s', path => {
    expect(has(page('', `https://a.com${path}`), 'url_format')).toBe(false)
  })
})

describe('image_name', () => {
  it.each(['IMG_1234', 'DSC00012', 'image-3', '123456', '2024-05-01', '1-1024x768', 'Screenshot 2024-05-01 101010', 'z4567891234567_ab12cd34',
    '480123456_1234567890_123456789_n', '3f2a9c1b8d7e6f50', '550e8400-e29b-41d4-a716-446655440000', 'a8f3k2j9d0s1l4m2'])('tên xấu: %s', n => {
    expect(isBadImageName(n)).toBe(true)
  })
  it.each(['van-phong-luat-su', 'logo', 'banner-2024', 'iphone-15-pro', 'hinh1', 'image', 'thanhlapdoanhnghiep2024', 'hero.a1b2c3d4'])('tên ổn: %s', n => {
    expect(isBadImageName(n)).toBe(false)
  })
  it('lấy tên gốc qua /_next/image và data-src', () => {
    const p = page('<img src="/_next/image?url=%2Fanh%2FIMG_1234.jpg&w=640&q=75"><img src="data:image/gif;base64,R0" data-src="/u/555555.png">')
    expect(p.extra!.badImageNames).toEqual(['IMG_1234', '555555'])
    expect(has(p, 'image_name')).toBe(true)
  })
  it('ảnh ở đầu trang, ảnh không phải file ảnh, hoặc không có src thì bỏ qua', () => {
    const p = page('<header><img src="/IMG_1.jpg"></header><img src="/avatar/3f2a9c1b8d7e6f50"><img><img src="/van-phong.webp">')
    expect(has(p, 'image_name')).toBe(false)
  })
})

describe('luật bài viết', () => {
  const ARTICLE_CODES: IssueCode[] = ['article_short', 'article_headings', 'article_images', 'breadcrumb_missing']
  const found = (p: PageData) => codes([p]).filter(c => ARTICLE_CODES.includes(c))
  const full = (w: number, h2: number, img: number, crumb = '<div class="breadcrumbs"></div>') =>
    `${crumb}${words(w - h2)}${'<h2>mục</h2>'.repeat(h2)}${'<img src="/anh-minh-hoa.jpg">'.repeat(img)}`

  it('đúng ngưỡng thì không báo, thiếu một thì báo', () => {
    expect(found(page(full(1500, 3, 3), undefined, ARTICLE_META))).toEqual([])
    expect(found(page(full(1600, 4, 4), undefined, ARTICLE_META))).toEqual([])
    expect(found(page(full(1499, 2, 2, ''), undefined, ARTICLE_META)).sort()).toEqual([...ARTICLE_CODES].sort())
  })
  it('trang thường và trang chủ không dính', () => {
    expect(found(page(words(10)))).toEqual([])
    expect(found(page(words(10), 'https://a.com/', ARTICLE_META))).toEqual([])
  })
  it.each([
    ARTICLE_META,
    '<meta property="article:published_time" content="2026-01-01">',
    '<script type="application/ld+json">{"@type":"Article"}</script>',
    '<script type="application/ld+json">{"@graph":[{"@type":"BlogPosting"}]}</script>',
  ])('nhận ra bài viết qua %s', head => {
    expect(found(page(words(10), undefined, head))).toContain('article_short')
  })
  it.each([
    '<div aria-label="breadcrumb"></div>',
    '<ol itemtype="https://schema.org/BreadcrumbList"></ol>',
    '<nav class="Breadcrumb">x</nav>',
    '<script type="application/ld+json">{"@type":"WebPage","breadcrumb":{"@type":"BreadcrumbList"}}</script>',
  ])('nhận ra breadcrumb: %s', crumb => {
    expect(found(page(crumb, undefined, ARTICLE_META))).not.toContain('breadcrumb_missing')
  })
})

describe('bản quét cũ và trang không có dữ kiện', () => {
  it('extra thiếu trường mới thì không sinh lỗi mới', () => {
    const p = page(`<h1>${'a'.repeat(80)}</h1>`, `https://a.com/abc--${'d'.repeat(80)}-`, ARTICLE_META)
    const old = { ...p.extra! }
    for (const k of ['words', 'contentHash', 'h2', 'contentImages', 'badImageNames', 'breadcrumb', 'article'] as const) delete old[k]
    expect(codes([{ ...p, extra: old }])).toEqual([])
    expect(codes([{ ...p, extra: undefined }])).toEqual([])
  })
  it('trang lỗi và danh sách rỗng', () => {
    expect(codes([emptyPage('https://a.com/x', 404, null)])).toEqual([])
    expect(codes([])).toEqual([])
  })
})
