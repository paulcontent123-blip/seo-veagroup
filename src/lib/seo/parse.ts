import * as cheerio from 'cheerio'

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
  let canonical = clean($('link[rel="canonical" i]').first().attr('href'))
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
  }
}
