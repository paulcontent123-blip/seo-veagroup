// Số liệu Google của từng trang (thay đổi 032 bước 2). Hàm thuần: không đọc database hay đồng hồ.
import type { PageData } from './parse'
import type { SpeedSample } from './speed-facts'

/** Địa chỉ mới có trong sitemap dưới chừng này ngày thì chưa báo "chưa index". */
export const NOT_INDEXED_MIN_AGE_DAYS = 14
/** Tranh từ khóa: từ khóa có từ chừng này lượt hiển thị (28 ngày) và trang đứng thứ hai chiếm từ tỷ lệ này. */
export const CANNIBAL_MIN_IMPRESSIONS = 20
export const CANNIBAL_SECOND_SHARE = 0.2

export interface IndexFact {
  verdict: string
  coverageState: string | null
  googleCanonical: string | null
  userCanonical: string | null
  lastCrawlTime: string | null
  checkedAt: string
}
export interface QueryFact { page: string; query: string; clicks: number; impressions: number; position: number; syncedAt: string }
export interface SiteFacts { index: Map<string, IndexFact>; queries: QueryFact[] }

export interface PageGoogle {
  index?: IndexFact
  /** Từ khóa của riêng trang này. */
  queries: QueryFact[]
  /** Từ khóa theo trang của cả web (kể cả trang không quét), dùng chung một mảng cho mọi trang. */
  siteQueries: QueryFact[]
}
export type AuditPage = PageData & {
  google?: PageGoogle
  /** Lần đầu thấy địa chỉ trong sitemap; không có nghĩa là đã có từ trước khi ghi nhận. */
  sitemapSince?: string
  /** Các lần đo tốc độ của trang (035), mới nhất đứng trước. */
  speed?: SpeedSample[]
}

export const isIndexed = (verdict: string) => verdict === 'PASS' || verdict === 'PARTIAL'
export const isNoindex = (robots: string | null) => !!robots && /\bnoindex\b|\bnone\b/i.test(robots)

const decode = (s: string) => { try { return decodeURIComponent(s) } catch { return s } }
const trimPath = (p: string) => decode(p).normalize('NFC').replace(/\/+$/, '')

/** So canonical: giữ giao thức, host, tham số; bỏ dấu / cuối, phần # và khác biệt mã hóa. */
export function canonicalKey(u: string): string {
  try {
    const x = new URL(u)
    return `${x.protocol}//${x.host}${trimPath(x.pathname)}${x.search}`
  } catch { return u }
}

/** Cùng một trang trong số liệu Google: thêm việc bỏ qua http/https, www. */
export function pageKey(u: string): string {
  try {
    const x = new URL(u)
    return `${x.hostname.replace(/^www\./, '')}${trimPath(x.pathname)}${x.search}`
  } catch { return u }
}

export interface PageShare { page: string; clicks: number; impressions: number; position: number }
export interface QueryShares { query: string; impressions: number; pages: PageShare[]; syncedAt: string }

/** Gộp theo từ khóa rồi theo trang. Vị trí trung bình có trọng số theo lượt hiển thị. Trang nhiều hiển thị đứng trước. */
export function queryShares(rows: QueryFact[]): QueryShares[] {
  type Acc = PageShare & { weighted: number; top: number }
  const byQuery = new Map<string, { pages: Map<string, Acc>; syncedAt: string }>()
  for (const r of rows) {
    const q = byQuery.get(r.query) ?? { pages: new Map<string, Acc>(), syncedAt: r.syncedAt }
    byQuery.set(r.query, q)
    if (Date.parse(r.syncedAt) < Date.parse(q.syncedAt)) q.syncedAt = r.syncedAt
    const k = pageKey(r.page)
    const p = q.pages.get(k) ?? { page: r.page, clicks: 0, impressions: 0, position: 0, weighted: 0, top: -1 }
    q.pages.set(k, p)
    if (r.impressions > p.top) { p.top = r.impressions; p.page = r.page.split('#')[0] }
    p.clicks += r.clicks
    p.impressions += r.impressions
    p.weighted += r.position * r.impressions
  }
  return [...byQuery].map(([query, q]) => {
    const pages = [...q.pages.values()]
      .map(p => ({ page: p.page, clicks: p.clicks, impressions: p.impressions, position: p.impressions ? p.weighted / p.impressions : 0 }))
      .sort((a, b) => b.impressions - a.impressions || a.page.localeCompare(b.page))
    return { query, impressions: pages.reduce((n, p) => n + p.impressions, 0), pages, syncedAt: q.syncedAt }
  })
}

export const isCannibal = (q: QueryShares) =>
  q.impressions >= CANNIBAL_MIN_IMPRESSIONS && q.pages.length > 1 && q.pages[1].impressions / q.impressions >= CANNIBAL_SECOND_SHARE

/** Gắn số liệu vào trang (sửa tại chỗ, để nơi nào giữ trang cũng thấy). */
export function attachGoogle(pages: AuditPage[], facts: SiteFacts | undefined): void {
  if (!facts) return
  const byPage = new Map<string, QueryFact[]>()
  for (const q of facts.queries) {
    const k = pageKey(q.page)
    const list = byPage.get(k)
    if (list) list.push(q); else byPage.set(k, [q])
  }
  for (const p of pages) p.google = { index: facts.index.get(p.url), queries: byPage.get(pageKey(p.url)) ?? [], siteQueries: facts.queries }
}

export const GOOGLE_CODES: ReadonlySet<string> = new Set(['not_indexed', 'google_canonical_diff', 'keyword_cannibal'])

/**
 * Lỗi từ số liệu Google đã biến mất có đủ căn cứ để tính "đã sửa" không: phải có số liệu mới hơn lần thấy lỗi trước.
 * `url` là vị trí lỗi trong bảng theo dõi (lỗi tranh từ khóa: kèm "#từ khóa").
 */
export function googleObserved(pages: AuditPage[]): (code: string, url: string, lastSeen: string) => boolean {
  const byUrl = new Map(pages.map(p => [p.url, p]))
  const sitemapRead = pages.some(p => p.extra?.inSitemap)
  const shares = new Map(queryShares(pages.find(p => p.google?.siteQueries.length)?.google?.siteQueries ?? []).map(q => [q.query, q]))
  return (code, url, lastSeen) => {
    const newer = (at: string) => Date.parse(at) > Date.parse(lastSeen)
    if (code === 'keyword_cannibal') {
      // Từ khóa không còn đủ lượt hiển thị thì chưa biết đã hết tranh hay chưa.
      const q = shares.get(url.slice(url.indexOf('#') + 1))
      return !!q && newer(q.syncedAt) && q.impressions >= CANNIBAL_MIN_IMPRESSIONS && !isCannibal(q)
    }
    const p = byUrl.get(url)
    const f = p?.google?.index
    if (!p || !f || !newer(f.checkedAt) || p.error || p.status === null || p.status >= 400) return false
    if (isNoindex(p.robots)) return true
    if (code === 'google_canonical_diff') return !!f.googleCanonical && !!p.canonical
    return isIndexed(f.verdict) || (sitemapRead && p.extra?.inSitemap === false)
  }
}
