import * as cheerio from 'cheerio'

/** Dữ kiện thêm (spec 007). Bản quét cũ không có thì các luật liên quan im lặng. */
export interface PageExtra {
  rawCanonical: string | null
  canonicalCount: number
  robotsMetaCount: number
  viewport: boolean
  lang: string | null
  mixed: number
  /** Có dấu vết GA4 hoặc Google Tag Manager trong HTML. */
  analytics?: boolean
  /** Số thẻ <a href> trỏ tới trang trong cùng website (không tính #, mailto, javascript). */
  internalLinks?: number
  finalUrl?: string
  inSitemap?: boolean
}

/** Dữ liệu SEO đọc từ HTML máy chủ trả về (không chạy JavaScript, giống lần đọc đầu của bot). */
export interface PageData {
  url: string
  path: string
  status: number | null
  error: string | null
  title: string | null
  description: string | null
  h1: string[]
  canonical: string | null
  robots: string | null          // meta robots + header X-Robots-Tag
  ogTitle: string | null
  hasOgImage: boolean
  jsonld: string[]               // các @type tìm thấy
  images: number
  imagesNoAlt: number
  textSample: string             // đoạn văn đầu, dùng làm nguyên liệu gợi ý
  extra?: PageExtra
}

const clean = (s: string | undefined | null) => {
  const t = (s ?? '').replace(/\s+/g, ' ').trim()
  return t.length ? t : null
}
const cap = (s: string | null, n: number) => (s && s.length > n ? s.slice(0, n) : s)

export function safePath(url: string): string {
  try { const u = new URL(url); return u.pathname + u.search } catch { return url }
}

export function emptyPage(url: string, status: number | null, error: string | null): PageData {
  return {
    url, path: safePath(url), status, error, title: null, description: null, h1: [], canonical: null, robots: null,
    ogTitle: null, hasOgImage: false, jsonld: [], images: 0, imagesNoAlt: 0, textSample: '',
  }
}

function collectTypes(node: unknown, out: Set<string>, depth = 0): void {
  if (depth > 4 || !node || typeof node !== 'object') return
  if (Array.isArray(node)) { node.forEach(n => collectTypes(n, out, depth + 1)); return }
  const o = node as Record<string, unknown>
  for (const t of [o['@type']].flat()) if (typeof t === 'string') out.add(t)
  collectTypes(o['@graph'], out, depth + 1)
}

const host = (u: URL) => u.hostname.replace(/^www\./, '')

/** Đích của mọi thẻ <a href> dẫn tới một trang web (http/https), đã đổi thành địa chỉ đầy đủ. */
function linksOf($: cheerio.CheerioAPI, url: string): URL[] {
  return $('a[href]').toArray().flatMap(el => {
    const href = ($(el).attr('href') ?? '').trim()
    if (!href || href.startsWith('#')) return []
    try { const u = new URL(href, url); return u.protocol.startsWith('http') ? [u] : [] } catch { return [] }
  })
}

/** Tên miền ngoài mà trang liên kết tới (dùng để so bản Googlebot thấy với bản người dùng thấy). */
export function externalHosts(html: string, url: string): string[] {
  const own = host(new URL(url))
  return [...new Set(linksOf(cheerio.load(html), url).map(host).filter(h => h !== own))]
}

export function parsePage(html: string, url: string, status: number, xRobotsTag: string | null = null): PageData {
  const $ = cheerio.load(html)
  $('br').replaceWith(' ')   // <br> ngăn cách chữ: bỏ đi sẽ dính hai từ ("công nhân<br/>gần")
  const meta = (selector: string) => clean($(selector).first().attr('content'))
  const robots = [meta('meta[name="robots" i]'), meta('meta[name="googlebot" i]'), clean(xRobotsTag)].filter(Boolean).join(', ') || null

  const types = new Set<string>()
  $('script[type="application/ld+json"]').each((_, el) => {
    try { collectTypes(JSON.parse($(el).text()), types) } catch { /* JSON-LD hỏng: coi như không có */ }
  })
  const imgs = $('img').toArray()
  const canonicals = $('link[rel="canonical" i]')
  let canonical = clean(canonicals.first().attr('href'))
  const extra: PageExtra = {
    rawCanonical: cap(canonical, 1000),
    canonicalCount: canonicals.length,
    robotsMetaCount: $('meta[name="robots" i]').length,
    viewport: /width\s*=\s*device-width/i.test(meta('meta[name="viewport" i]') ?? ''),
    lang: clean($('html').attr('lang')),
    internalLinks: linksOf($, url).filter(u => { try { return host(u) === host(new URL(url)) } catch { return false } }).length,
    // Tìm trong toàn bộ HTML: Next.js có thể chỉ để mã đo trong dữ liệu nạp trang, chưa thành thẻ <script>.
    analytics: /googletagmanager\.com|google-analytics\.com|\bG-[A-Z0-9]{8,12}\b|\bGTM-[A-Z0-9]{5,9}\b|\b(gaId|gtmId)\b/.test(html),
    mixed: url.startsWith('https://')
      ? $('img[src], script[src], iframe[src], video[src], audio[src], source[src], link[rel="stylesheet" i][href]').toArray()
        .filter(el => /^http:\/\//i.test(($(el).attr('src') ?? $(el).attr('href') ?? '').trim())).length
      : 0,
  }
  if (canonical) { try { canonical = new URL(canonical, url).href } catch { /* giữ nguyên chuỗi lạ */ } }

  // Next có thể đưa <title>/<meta> vào cuối body khi stream metadata, nên không giới hạn trong <head>.
  const title = clean($('title').not('svg title').first().text())
  const h1 = $('h1').toArray().map(el => clean($(el).text())).filter((s): s is string => !!s)
  const paragraph = $('main p, article p, p').toArray().map(el => clean($(el).text())).find(s => s && s.length >= 40) ?? ''

  return {
    url, path: safePath(url), status, error: null,
    title: cap(title, 500), description: cap(meta('meta[name="description" i]'), 1000),
    h1: h1.slice(0, 5).map(s => s.slice(0, 300)),
    canonical: cap(canonical, 1000), robots: cap(robots, 300), ogTitle: cap(meta('meta[property="og:title" i]'), 500),
    hasOgImage: !!meta('meta[property="og:image" i]'), jsonld: [...types].slice(0, 10),
    images: imgs.length, imagesNoAlt: imgs.filter(el => $(el).attr('alt') === undefined).length,
    textSample: paragraph.slice(0, 400),
    extra,
  }
}
