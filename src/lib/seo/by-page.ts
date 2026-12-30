// Xem lỗi và số liệu Google theo từng trang của web (thay đổi 032). Hàm thuần: gom lại dữ liệu đã có, không đụng DB.
import type { AppliedRow } from './applied'
import { isCannibal, isIndexed, pageKey, queryShares, type AuditPage, type PageShare } from './google-facts'
import type { PageData } from './parse'
import { SITE_CODES, type Issue, type IssueCode } from './rules'
import { fixWayOf, type FixWay, type TrackRow } from './tracking'

export interface PageRow<I = Issue> {
  path: string
  title: string | null
  issues: I[]
  high: number
  medium: number
  ways: Record<FixWay, number>
  /** Theo bảng theo dõi: lỗi của trang đã sửa và còn mở. Cả hai bằng 0 khi chưa có dữ liệu. */
  fixed: number
  open: number
  /** Lần quét gần nhất trang trả mã 200. Chỉ những trang này được hỏi Google (xem `loadPages` trong jobs/index-status). */
  ok: boolean
  google: PageGoogleSummary
}

/** Trùng `DEMO_SITE` trong ./store (có test giữ khớp). Không nhập thẳng vì file này chạy cả trên trình duyệt. */
const DEMO = 'demo'

/** Vì sao một trang chưa có kết quả index: chữ ở bảng từng trang (`label`, `hint`) và ở trang chi tiết (`note`). */
export function noIndexReason(site: string, ok: boolean): { label: string; hint: string; note: string } {
  if (site === DEMO) return { label: 'Chưa hỏi', hint: 'Site mẫu không hỏi Google', note: 'Site mẫu không hỏi Google.' }
  if (!ok) return { label: 'Không hỏi', hint: 'Trang đang lỗi hoặc chuyển hướng', note: 'Không hỏi Google vì trang đang lỗi hoặc chuyển hướng.' }
  return { label: 'Chưa hỏi', hint: 'Chưa tới lượt hỏi Google', note: 'Chưa hỏi Google. Dự kiến có trong 7 ngày, hệ thống tự lấy.' }
}

/** Số Google của một trang. null là chưa có dữ liệu, không phải 0. */
export interface PageGoogleSummary {
  index: { indexed: boolean; reason: string | null } | null
  clicks: number | null
  impressions: number | null
  position: number | null
}

/**
 * Click, hiển thị cộng từ các từ khóa của trang trong 28 ngày; vị trí có trọng số theo lượt hiển thị.
 * Từ khóa Google ẩn danh không có trong số liệu, nên tổng có thể thấp hơn Search Console.
 */
export function googleSummary(page: AuditPage): PageGoogleSummary {
  const fact = page.google?.index
  const q = page.google?.queries ?? []
  const impressions = q.reduce((n, r) => n + r.impressions, 0)
  return {
    index: fact ? { indexed: isIndexed(fact.verdict), reason: fact.coverageState } : null,
    clicks: q.length ? q.reduce((n, r) => n + r.clicks, 0) : null,
    impressions: q.length ? impressions : null,
    position: impressions ? q.reduce((n, r) => n + r.position * r.impressions, 0) / impressions : null,
  }
}

export interface PageKeyword {
  query: string
  clicks: number
  impressions: number
  position: number
  /** Trang khác đang tranh từ khóa này (theo ngưỡng của luật tranh từ khóa). `scanned`: đường dẫn nếu trang đó có trong lần quét. */
  rivals: (PageShare & { scanned: string | null })[]
}

/** Từ khóa của một trang, nhiều lượt hiển thị đứng trước. */
export function pageKeywords(page: AuditPage, pages: PageData[]): PageKeyword[] {
  const mine = pageKey(page.url)
  const contested = new Map(queryShares(page.google?.siteQueries ?? []).filter(isCannibal).map(q => [q.query, q.pages]))
  const scanned = new Map(pages.map(p => [pageKey(p.url), p.path]))
  return queryShares(page.google?.queries ?? []).map(q => {
    const { clicks, impressions, position } = q.pages[0]
    const rivals = (contested.get(q.query) ?? []).filter(p => pageKey(p.page) !== mine).map(p => ({ ...p, scanned: scanned.get(pageKey(p.page)) ?? null }))
    return { query: q.query, clicks, impressions, position, rivals }
  }).sort((a, b) => b.impressions - a.impressions || a.query.localeCompare(b.query))
}

/** Lần Google đọc gần nhất theo địa chỉ. Địa chỉ không có trong map là chưa có dữ liệu; null là Google chưa báo lần đọc nào. */
export const crawlTimes = (pages: AuditPage[]) =>
  new Map(pages.flatMap(p => (p.google?.index ? [[p.url, p.google.index.lastCrawlTime] as const] : [])))

/** Giờ lấy số Google của web: đợt đồng bộ từ khóa, và lần hỏi index mới nhất (mỗi trang được hỏi một ngày khác nhau). */
export function googleTimes(pages: AuditPage[]): { queries: string | null; index: string | null } {
  const checked = pages.flatMap(p => (p.google?.index ? [p.google.index.checkedAt] : []))
  return {
    queries: pages.find(p => p.google?.siteQueries.length)?.google?.siteQueries[0].syncedAt ?? null,
    index: checked.sort((a, b) => Date.parse(b) - Date.parse(a))[0] ?? null,
  }
}

/** Web chưa có quyền Search Console: chưa có số nào và `domains.gsc_site_url` để trống. Không đọc được dòng web thì không kết luận. */
export const noGscAccess = (pages: AuditPage[], domain: { gsc_site_url: string | null } | null) =>
  !!domain && !domain.gsc_site_url && !pages.some(p => p.google?.index || p.google?.siteQueries.length)

export const pageHref = (site: string, path: string) => `/audit/${site}/trang?path=${encodeURIComponent(path)}`

/** Đường dẫn cho người đọc: bỏ mã hóa %C3%A1… Chuỗi mã hóa hỏng thì giữ nguyên. */
export const readablePath = (path: string) => { try { return decodeURIComponent(path) } catch { return path } }

const countWays = (issues: Pick<Issue, 'code'>[]) => {
  const w: Record<FixWay, number> = { 1: 0, 2: 0, 3: 0 }
  for (const i of issues) w[fixWayOf(i.code)]++
  return w
}

/** Phần của một dòng trang không phụ thuộc bộ lọc: đủ nhỏ để gửi xuống trình duyệt (không có chữ của trang). */
export type PageBase = Pick<PageRow, 'path' | 'title' | 'ok' | 'google' | 'fixed' | 'open'>

export function pageBases(pages: PageData[], tracking: TrackRow[] | null): PageBase[] {
  const progress = new Map<string, { fixed: number; open: number }>()
  for (const r of tracking ?? []) {
    if (SITE_CODES.has(r.code as IssueCode)) continue
    const p = progress.get(r.path) ?? { fixed: 0, open: 0 }
    if (r.status === 'fixed') p.fixed++; else p.open++
    progress.set(r.path, p)
  }
  const byPath = new Map<string, PageBase>()
  for (const p of pages) {
    if (!byPath.has(p.path)) byPath.set(p.path, { path: p.path, title: p.title, ok: p.status === 200, google: googleSummary(p), ...(progress.get(p.path) ?? { fixed: 0, open: 0 }) })
  }
  return [...byPath.values()]
}

/**
 * Chia lỗi về từng trang. Lỗi của cả web (robots.txt, chứng chỉ, http…) để riêng ở `common`, nên tổng lỗi các trang cộng `common`
 * luôn bằng số lỗi đưa vào. Trang không có lỗi vẫn có một dòng.
 */
export function assignIssues<I extends Pick<Issue, 'code' | 'severity' | 'path'>>(bases: PageBase[], issues: I[]): { rows: PageRow<I>[]; common: I[] } {
  const byPath = new Map(bases.map(b => [b.path, [] as I[]]))
  const common: I[] = []
  for (const i of issues) {
    const own = SITE_CODES.has(i.code) ? undefined : byPath.get(i.path)
    if (own) own.push(i); else common.push(i)
  }
  const rows = bases.map(b => {
    const own = byPath.get(b.path) ?? []
    const high = own.filter(i => i.severity === 'high').length
    return { ...b, issues: own, high, medium: own.length - high, ways: countWays(own) }
  })
  return { rows: rows.sort((a, b) => b.high - a.high || b.medium - a.medium || a.path.localeCompare(b.path)), common }
}

export const groupByPage = (pages: PageData[], issues: Issue[], tracking: TrackRow[] | null): { rows: PageRow[]; common: Issue[] } =>
  assignIssues(pageBases(pages, tracking), issues)

/** Tìm trang theo đường dẫn trên địa chỉ; người gõ tay có thể dùng dấu tiếng Việt chưa mã hóa. */
export function findPage(pages: PageData[], path: string): PageData | undefined {
  return pages.find(p => p.path === path) ?? pages.find(p => readablePath(p.path) === readablePath(path))
}

const AFTER: Record<string, string> = {
  canonical: 'Trỏ về chính trang', robots: 'Cho Google lập chỉ mục và hiện đoạn trích', share: 'Tiêu đề trang kèm ảnh mặc định của web',
}
/** Trước và sau của một bản sửa đang áp dụng, bằng lời người đọc hiểu được. */
export const beforeAfter = (o: Pick<AppliedRow, 'field' | 'original' | 'value'>) => ({
  before: o.original?.trim() || '(không có)', after: AFTER[o.field] ?? o.value,
})
