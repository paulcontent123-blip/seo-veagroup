import * as cheerio from 'cheerio'
import { mapLimit } from '../jobs/pool'
import { emptyPage, externalHosts, parsePage, type PageData } from './parse'
import { bareAndWww, checkCert, checkHttpRedirect, checkOtherHost, type BadCanonical, type RobotsFact, type SiteChecks } from './site-checks'

export const MAX_PAGES = 20
export const PAGE_TIMEOUT_MS = 8_000
export const MAX_BYTES = 2_000_000
export const TIME_BUDGET_MS = 45_000
export const CONCURRENCY = 3
export const USER_AGENT = 'VEA-SEO-Audit/1.0 (+quet-noi-bo)'

export interface Target {
  /** Gốc để quét, ví dụ https://nothue.com */
  base: URL
  /** Đường dẫn trang chủ và nơi tìm sitemap (site mẫu nằm dưới /demo-site). */
  root?: string
  /**
   * true CHỈ cho site mẫu của chính ứng dụng (APP_BASE_URL do người vận hành cấu hình): cho phép http/localhost,
   * vẫn bắt buộc cùng origin. Web thật luôn qua lớp chặn bên dưới.
   */
  trusted?: boolean
}

const stripWww = (h: string) => h.toLowerCase().replace(/^www\./, '')

/** Chỉ cho phép đúng site đang quét; web thật: chỉ https, không IP/localhost/tên nội bộ (chống SSRF, kể cả qua chuyển hướng). */
export function allowedUrl(url: URL, target: Target): boolean {
  if (target.trusted) return url.origin === target.base.origin
  if (url.protocol !== 'https:' || url.port !== '' || url.username || url.password) return false
  const h = url.hostname.toLowerCase()
  if (h === 'localhost' || /\.(localhost|local|internal)$/.test(h)) return false
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h) || h.includes(':') || h.startsWith('[')) return false
  return stripWww(h) === stripWww(target.base.hostname)
}

interface Fetched { status: number; body: string; contentType: string; xRobots: string | null; finalUrl: URL }
export type FetchImpl = typeof fetch

async function readCapped(res: Response): Promise<string> {
  if (!res.body) return ''
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  while (size < MAX_BYTES) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    size += value.length
  }
  await reader.cancel().catch(() => {})
  return new TextDecoder().decode(Buffer.concat(chunks).subarray(0, MAX_BYTES))
}

/** GET có kiểm địa chỉ ở MỌI bước chuyển hướng. Ném lỗi nếu bị chặn hoặc lỗi mạng. */
export async function safeGet(start: URL, target: Target, fetchImpl: FetchImpl = fetch, extraHeaders: Record<string, string> = {}): Promise<Fetched> {
  let url = start
  const signal = AbortSignal.timeout(PAGE_TIMEOUT_MS)
  for (let hop = 0; hop <= 4; hop++) {
    if (!allowedUrl(url, target)) throw new Error(`địa chỉ không được phép: ${url.protocol}//${url.hostname}`)
    const res = await fetchImpl(url, {
      method: 'GET', redirect: 'manual', signal, cache: 'no-store',
      headers: { 'user-agent': USER_AGENT, accept: 'text/html,application/xml;q=0.9,*/*;q=0.5', ...extraHeaders },
    })
    const location = res.headers.get('location')
    if (res.status >= 300 && res.status < 400 && location) {
      await res.body?.cancel().catch(() => {})
      url = new URL(location, url)
      continue
    }
    return {
      status: res.status, body: await readCapped(res), contentType: res.headers.get('content-type') ?? '',
      xRobots: res.headers.get('x-robots-tag'), finalUrl: url,
    }
  }
  throw new Error('chuyển hướng quá nhiều lần')
}

// ───────── robots.txt ─────────
export interface Robots { rules: { allow: boolean; pattern: string }[]; sitemaps: string[] }

/** Có `bot`: đọc đúng nhóm của bot đó, không có nhóm riêng thì đọc nhóm * (như Google). */
export function parseRobots(text: string, bot?: string): Robots {
  const out: Robots = { rules: [], sitemaps: [] }
  const named = bot && new RegExp(`^\\s*user-agent\\s*:\\s*${bot}\\s*(#.*)?$`, 'im').test(text)
  const isMine = (v: string) => bot
    ? (named ? v.toLowerCase() === bot.toLowerCase() : v === '*')
    : v === '*' || v.toLowerCase().startsWith('vea-seo')
  let applies = false
  let inAgents = false
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim()
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line)
    if (!m) continue
    const key = m[1].toLowerCase()
    const value = m[2].trim()
    if (key === 'sitemap') { out.sitemaps.push(value); continue }
    if (key === 'user-agent') {
      const mine = isMine(value)
      applies = inAgents ? applies || mine : mine
      inAgents = true
      continue
    }
    inAgents = false
    if (applies && (key === 'allow' || key === 'disallow') && value) out.rules.push({ allow: key === 'allow', pattern: value })
  }
  return out
}

function robotsRegex(pattern: string): RegExp {
  const anchored = pattern.endsWith('$')
  const body = (anchored ? pattern.slice(0, -1) : pattern)
    .split('*')
    .map(p => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*')
  return new RegExp('^' + body + (anchored ? '$' : ''))
}

/** Luật khớp dài nhất thắng; hòa thì Allow thắng (như Google). Hỗ trợ * và $. */
export function robotsAllows(robots: Robots, path: string): boolean {
  let best: { allow: boolean; len: number } | null = null
  for (const r of robots.rules) {
    if (!robotsRegex(r.pattern).test(path)) continue
    if (!best || r.pattern.length > best.len || (r.pattern.length === best.len && r.allow)) best = { allow: r.allow, len: r.pattern.length }
  }
  return best ? best.allow : true
}

// ───────── sitemap ─────────
export function parseSitemap(xml: string): { pages: string[]; children: string[] } {
  const $ = cheerio.load(xml, { xml: true })
  const locs = (sel: string) => $(sel).toArray().map(el => $(el).text().trim()).filter(Boolean)
  return { pages: locs('urlset > url > loc'), children: locs('sitemapindex > sitemap > loc') }
}

const ASSET = /\.(jpe?g|png|gif|webp|svg|ico|pdf|xml|json|txt|css|js|mp4|mp3|zip|docx?|xlsx?)$/i

function normalize(href: string, base: URL, target: Target): string | null {
  try {
    const u = new URL(href, base)
    u.hash = ''
    return allowedUrl(u, target) && !ASSET.test(u.pathname) ? u.href : null
  } catch { return null }
}

function sameSite(href: string, base: URL, target: Target): string | null {
  try {
    const u = new URL(href, base)
    return allowedUrl(u, target) ? u.href : null
  } catch { return null }
}

function describe(e: unknown): string {
  const err = e as { name?: string; message?: string; cause?: { code?: string } }
  const msg = err.name === 'TimeoutError' || err.name === 'AbortError' ? 'timeout' : err.cause?.code ?? err.message ?? 'lỗi không rõ'
  return String(msg).slice(0, 200)
}

export interface CrawlResult { pages: PageData[]; usedSitemap: boolean; notes: string[]; site: SiteChecks }

const MAX_CANONICAL_CHECKS = 10

// Chỉ dùng trên website của chính công ty, để phát hiện web bị chèn mã hiện nội dung khác cho Google.
const AS_VISITOR = { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36', referer: 'https://www.google.com/' }
const AS_GOOGLEBOT = { 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' }

async function compareViews(url: URL, target: Target, fetchImpl: FetchImpl): Promise<SiteChecks['disguise']> {
  try {
    const [user, bot] = await Promise.all([safeGet(url, target, fetchImpl, AS_VISITOR), safeGet(url, target, fetchImpl, AS_GOOGLEBOT)])
    // Tường lửa thường chặn Googlebot giả: không kết luận. Chuyển hướng ra ngoài website làm safeGet báo lỗi.
    if (user.status >= 400 || bot.status >= 400) return null
    const title = (r: Fetched) => parsePage(r.body, r.finalUrl.href, r.status).title
    const seen = new Set(externalHosts(user.body, user.finalUrl.href))
    return {
      userUrl: user.finalUrl.href, botUrl: bot.finalUrl.href, userTitle: title(user), botTitle: title(bot),
      botOnlyHosts: externalHosts(bot.body, bot.finalUrl.href).filter(h => !seen.has(h)).slice(0, 5),
    }
  } catch { return null }
}
export const MISSING_PROBE = '/vea-seo-kiem-tra-trang-khong-ton-tai'

/** Quét tối đa `maxPages` trang của một site, trang chủ đứng đầu. Lỗi của từng trang được ghi lại, không ném. */
export async function crawlSite(
  target: Target,
  opts: { maxPages?: number; fetchImpl?: FetchImpl; now?: () => number; certCheck?: typeof checkCert } = {},
): Promise<CrawlResult> {
  const { maxPages = MAX_PAGES, fetchImpl = fetch, now = Date.now, certCheck = checkCert } = opts
  const deadline = now() + TIME_BUDGET_MS
  const root = target.root ?? '/'
  const home = new URL(root, target.base)
  const notes: string[] = []

  // 1. Trang chủ trước: không tới được thì dừng ngay (domain chưa deploy, sai chứng chỉ...).
  let homeRes: Fetched
  try { homeRes = await safeGet(home, target, fetchImpl) } catch (e) { throw new Error(`Không truy cập được trang chủ: ${describe(e)}`) }

  // 2. robots.txt
  let robots: Robots = { rules: [], sitemaps: [] }
  let robotsText = ''
  const fact: RobotsFact = { status: null, html: false, bytes: 0, sitemaps: [], blockedGoogle: [], blockedBing: [] }
  try {
    const r = await safeGet(new URL('/robots.txt', homeRes.finalUrl), target, fetchImpl)
    fact.status = r.status
    fact.html = /html/i.test(r.contentType)
    fact.bytes = Buffer.byteLength(r.body)
    if (r.status === 200 && !fact.html) { robotsText = r.body; robots = parseRobots(r.body) }
    else notes.push('Không có robots.txt')
  } catch { notes.push('Không đọc được robots.txt') }

  // Chứng chỉ và chuyển hướng http chạy song song với việc quét trang. Site mẫu (localhost) bỏ qua.
  const hosts = target.trusted ? [] : bareAndWww(target.base.hostname)
  const certs = Promise.all(hosts.map(h => certCheck(h)))
  const http = Promise.all(hosts.map(h => checkHttpRedirect(h, homeRes.finalUrl.hostname, fetchImpl)))
  const otherHost = target.trusted ? Promise.resolve(null) : checkOtherHost(homeRes.finalUrl.hostname, fetchImpl)
  const missing = safeGet(new URL((target.root ?? '').replace(/\/$/, '') + MISSING_PROBE, homeRes.finalUrl), target, fetchImpl)
    .then(r => r.status, () => null)
  const disguise = target.trusted ? Promise.resolve(null) : compareViews(homeRes.finalUrl, target, fetchImpl)
  const sitemapLines = Promise.all(robots.sitemaps.slice(0, 3).map(async value => {
    const absolute = /^https?:\/\//i.test(value)
    const url = sameSite(value, homeRes.finalUrl, target)
    let status: number | null = null   // null: sitemap ở host khác hoặc lỗi mạng, không kết luận
    if (url) { try { status = (await safeGet(new URL(url), target, fetchImpl)).status } catch { /* bỏ qua */ } }
    return { value: value.slice(0, 300), absolute, status }
  }))

  // 3. sitemap
  const found = new Set<string>()
  // Địa chỉ thuộc tên miền khác không quét được, nhưng phải ghi lại chứ không lặng lẽ bỏ qua.
  const isForeign = (value: string) => {
    try { return stripWww(new URL(value, homeRes.finalUrl).hostname) !== stripWww(homeRes.finalUrl.hostname) } catch { return false }
  }
  const foreignLocs = new Set<string>()
  const queue = [...robots.sitemaps, new URL(root.replace(/\/?$/, '/') + 'sitemap.xml', homeRes.finalUrl).href]
  const seen = new Set<string>()
  while (queue.length && seen.size < 5 && found.size < maxPages * 3 && now() < deadline) {
    const sm = sameSite(queue.shift()!, homeRes.finalUrl, target)
    if (!sm || seen.has(sm)) continue
    seen.add(sm)
    try {
      const r = await safeGet(new URL(sm), target, fetchImpl)
      if (r.status !== 200) continue
      const { pages, children } = parseSitemap(r.body)
      for (const u of [...pages, ...children]) if (isForeign(u)) foreignLocs.add(u)
      for (const p of pages) { const n = normalize(p, homeRes.finalUrl, target); if (n) found.add(n) }
      queue.push(...children)
    } catch { /* sitemap lỗi: bỏ qua, còn cách khác */ }
  }
  const usedSitemap = found.size > 0

  // 4. Không có sitemap: lấy liên kết nội bộ trên trang chủ.
  if (!usedSitemap) {
    notes.push(`${foreignLocs.size ? 'Sitemap chỉ chứa địa chỉ của tên miền khác' : 'Không tìm thấy sitemap'}, quét theo liên kết trên trang chủ`)
    const $ = cheerio.load(homeRes.body)
    $('a[href]').each((_, el) => { const n = normalize($(el).attr('href')!, homeRes.finalUrl, target); if (n) found.add(n) })
  }

  const homeUrl = homeRes.finalUrl.href
  const rest = [...found].filter(u => u !== homeUrl && u !== home.href).slice(0, maxPages - 1)
  const toPage = (r: Fetched, url: string): PageData => {
    if (!(r.status < 400 && /html/i.test(r.contentType))) return emptyPage(url, r.status, r.status < 400 ? 'không phải trang HTML' : null)
    const page = parsePage(r.body, url, r.status, r.xRobots)
    page.extra = { ...page.extra!, finalUrl: r.finalUrl.href, inSitemap: usedSitemap && found.has(url) }
    return page
  }

  const others = await mapLimit(rest, CONCURRENCY, async url => {
    if (!robotsAllows(robots, new URL(url).pathname)) { notes.push(`robots.txt chặn: ${new URL(url).pathname}`); return null }
    if (now() >= deadline) return null
    try { return toPage(await safeGet(new URL(url), target, fetchImpl), url) } catch (e) { return emptyPage(url, null, describe(e)) }
  })
  if (now() >= deadline) notes.push('Hết thời gian quét, chỉ có một phần số trang')

  const pages = [toPage(homeRes, homeUrl), ...others.filter((p): p is PageData => !!p)]

  // robots.txt đối với Googlebot và Bingbot: trang chủ và các URL trong sitemap.
  const paths = [...new Set([home.pathname, ...(usedSitemap ? [...found] : []).map(u => new URL(u).pathname)])]
  const blocked = (bot: string) => {
    const rules = parseRobots(robotsText, bot)
    return paths.filter(p => !robotsAllows(rules, p)).slice(0, 5)
  }
  fact.blockedGoogle = blocked('Googlebot')
  fact.blockedBing = blocked('Bingbot')
  fact.sitemaps = await sitemapLines

  // Canonical trỏ sang URL khác (cùng website): URL đó phải trả 200 trực tiếp và được lập chỉ mục.
  const targets = [...new Set(pages.flatMap(p => {
    const c = p.canonical && sameSite(p.canonical, homeRes.finalUrl, target)
    return c && c !== (p.extra?.finalUrl ?? p.url) ? [c] : []
  }))].slice(0, MAX_CANONICAL_CHECKS)
  const checked = await mapLimit(targets, CONCURRENCY, async (url): Promise<BadCanonical | null> => {
    if (now() >= deadline) return null
    try {
      const r = await safeGet(new URL(url), target, fetchImpl)
      if (r.status >= 400) return { target: url, reason: `trả mã ${r.status}` }
      if (r.finalUrl.href !== url) return { target: url, reason: 'bị chuyển hướng' }
      const robotsTag = parsePage(r.body, url, r.status, r.xRobots).robots
      return /\bnoindex\b|\bnone\b/i.test(robotsTag ?? '') ? { target: url, reason: 'đang noindex' } : null
    } catch { return null }
  })

  const present = <T,>(list: (T | null)[]) => list.filter((x): x is T => x !== null)
  const site: SiteChecks = {
    origin: homeRes.finalUrl.origin, robots: fact,
    certs: present(await certs), http: present(await http), badCanonicals: present(checked),
    foreign: {
      robots: robots.sitemaps.filter(isForeign).slice(0, 3).map(s => s.slice(0, 300)),
      sitemap: [...foreignLocs].slice(0, 3).map(s => s.slice(0, 300)), sitemapCount: foreignLocs.size,
    },
    disguise: await disguise,
    missingStatus: await missing, otherHost: await otherHost,
  }
  return { pages, usedSitemap, notes: notes.slice(0, 10), site }
}
