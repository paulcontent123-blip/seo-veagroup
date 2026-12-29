// Theo dõi từng lỗi SEO qua các lần quét (thay đổi 027). Hàm thuần: không đụng DB, dễ kiểm thử.
import { AUTO_CODES } from './auto'
import { fixFieldOf, TEXT_FIX_CODES, type FixField } from './fixes'
import { GOOGLE_CODES } from './google-facts'
import { SITE_CODES, type Issue, type IssueCode, type IssueSeverity } from './rules'
import type { SiteChecks } from './site-checks'
import { SPEED_CODES } from './speed-facts'

export type TrackStatus = 'open' | 'fixed' | 'reopened'
export type FixedVia = 'dashboard' | 'ngoai'

export interface TrackRow {
  code: string
  path: string
  /** URL đầy đủ của lỗi. Cùng loại lỗi, cùng đường dẫn nhưng khác URL (http và http://www) là hai lỗi khác nhau. */
  url: string
  severity: IssueSeverity
  message: string
  current: string | null
  status: TrackStatus
  firstSeen: string
  lastSeen: string
  fixedAt: string | null
  reopenedAt: string | null
  reopenCount: number
  unseenScans: number
  fixedVia: FixedVia | null
  overrideId: string | null
}

/** Cách sửa theo yêu cầu techlead: 1 hệ thống tự làm hết, 2 một nửa hệ thống một nửa người, 3 chỉ người làm. */
export type FixWay = 1 | 2 | 3

export const FIX_WAY_LABEL: Record<FixWay, string> = {
  1: 'Cách 1: hệ thống tự làm',
  2: 'Cách 2: hệ thống một nửa, người một nửa',
  3: 'Cách 3: chỉ người làm',
}

export const FIX_WAY_SHORT: Record<FixWay, string> = { 1: 'Hệ thống tự làm', 2: 'Hệ thống + người', 3: 'Chỉ người làm' }

/** Mô tả ngắn mỗi cách: hệ thống làm gì, người làm gì (hiện khi lọc theo cách). */
export const FIX_WAY_HELP: Record<FixWay, string> = {
  1: 'Hệ thống tự làm hết: bấm Sửa (hoặc Sửa hàng loạt) trên web đã cài gói, xong sẽ ghi ở mục "Đã sửa gần đây" kèm ngày. Web chưa cài gói thì phải sửa tay.',
  2: 'Hệ thống làm một nửa: hệ thống áp dụng lên web sau khi người duyệt hoặc nhập nội dung (tiêu đề, mô tả, hoặc xác nhận mở noindex). Hệ thống theo dõi và quét lại để biết người đã làm chưa.',
  3: 'Chỉ người làm: mỗi lỗi có hướng dẫn bên dưới. Sửa trên web xong, bấm Quét lại để hệ thống xác nhận và tính vào tiến độ.',
}

/**
 * Cách 1 = lỗi có đúng một cách sửa đúng (AUTO_CODES). Cách 2 = hệ thống áp được lên web nhưng cần người quyết hoặc nhập nội dung
 * (bấm sửa có thể là cố ý như noindex, hoặc tiêu đề và mô tả). Cách 3 = còn lại: hệ thống chỉ phát hiện, nhắc và quét lại.
 * Cách 1 và 2 chỉ dùng được trên web đã cài gói nhận sửa đổi.
 */
export function fixWayOf(code: string): FixWay {
  if (AUTO_CODES.has(code as IssueCode)) return 1
  if (fixFieldOf(code) || TEXT_FIX_CODES.has(code as IssueCode)) return 2
  return 3
}

export const keyOf = (code: string, url: string) => `${code}|${url}`

/** Vị trí của lỗi: URL, kèm dấu # và định danh nếu có nhiều lỗi cùng loại trên cùng URL (http và http://www cùng trỏ về "/"). */
export const locationOf = (i: Pick<Issue, 'url' | 'subject'>) => (i.subject ? `${i.url}#${i.subject}` : i.url)

/** Trường của `seo_overrides` mà một bản sửa của loại lỗi này ghi vào; null nếu loại lỗi không sửa từ dashboard. */
export function overrideFieldOf(code: string): FixField | 'title' | 'description' | null {
  if (code.startsWith('title_')) return 'title'
  if (code.startsWith('desc_')) return 'description'
  return fixFieldOf(code)
}

export interface Observed {
  /** Đường dẫn các trang đọc được bình thường (200, không lỗi). Chỉ trang này mới đủ căn cứ để nói lỗi đã hết. */
  okPaths: ReadonlySet<string>
  /** Đường dẫn mọi trang đã quét, kể cả trang lỗi (để biết lỗi "trang lỗi" đã hết). */
  allPaths: ReadonlySet<string>
  /**
   * Kiểm tra cấp web (robots, sitemap, SSL...) có cho kết quả tin được trong lượt quét này không: true/false cho cả nhóm,
   * hoặc hàm theo từng loại lỗi (xem `siteKnownFor`). Kiểm tra hỏng giữa chừng thì lỗi biến mất chưa chứng tỏ đã sửa.
   */
  siteChecked: boolean | ((code: string) => boolean)
  /** Lỗi từ số liệu Google: có số mới hơn lần thấy lỗi không (xem `googleObserved`). Không truyền thì không kết luận đã sửa. */
  google?: (code: string, url: string, lastSeen: string) => boolean
  /** Lỗi tốc độ: số đo mới đã đủ để nói đã sửa chưa (xem `speedObserved`). Không truyền thì không kết luận đã sửa. */
  speed?: (code: string, url: string, lastSeen: string) => boolean
}

/**
 * Từng loại lỗi cấp web chỉ đáng tin khi phép kiểm tra tương ứng thật sự có dữ liệu. Ví dụ không tải được robots.txt thì các lỗi
 * về robots không hiện, nhưng không phải vì đã sửa; mạng chập chờn không được làm số "đã sửa" nhảy lên rồi tụt xuống.
 */
export function siteKnownFor(site: SiteChecks): (code: string) => boolean {
  const robotsRead = site.robots.status !== null && site.robots.status < 500
  return code => {
    switch (code) {
      case 'robots_blocks': case 'robots_invalid': case 'robots_no_sitemap': case 'bingbot_blocked': return robotsRead
      case 'sitemap_wrong_host': return robotsRead && site.foreign !== undefined
      case 'ssl_invalid': case 'ssl_expiring': return site.certs.length > 0
      case 'http_redirect': return site.http.length > 0
      case 'soft_404': return site.missingStatus !== undefined && site.missingStatus !== null
      case 'host_duplicate': return site.otherHost !== undefined && site.otherHost !== null
      case 'bot_redirect': case 'bot_content': return site.disguise !== undefined && site.disguise !== null
      default: return true
    }
  }
}

const PAGE_FAIL_CODES: ReadonlySet<string> = new Set(['http_error', 'server_error'])

/** Lượt quét này có nhìn thấy "chỗ" của lỗi không. Không thấy thì lỗi biến mất cũng chưa chứng tỏ đã sửa. */
function observable({ code, path, url, lastSeen }: TrackRow, o: Observed): boolean {
  if (GOOGLE_CODES.has(code)) return o.google?.(code, url, lastSeen) ?? false
  if (SPEED_CODES.has(code)) return o.speed?.(code, url, lastSeen) ?? false
  if (SITE_CODES.has(code as IssueCode)) return typeof o.siteChecked === 'function' ? o.siteChecked(code) : o.siteChecked
  if (PAGE_FAIL_CODES.has(code)) return o.allPaths.has(path)
  return o.okPaths.has(path)
}

export interface Diff {
  /** Các dòng mới hoặc đổi so với trước: ghi vào DB. */
  rows: TrackRow[]
  /** Các lỗi vừa chuyển sang "đã sửa" (để tra xem sửa bằng gì). */
  newlyFixed: TrackRow[]
}

/**
 * Đối chiếu lỗi lần trước với lỗi lần này:
 * - lỗi mới → open; lỗi còn → cập nhật last_seen; lỗi quay lại sau khi đã sửa → reopened;
 * - lỗi hết và lượt này nhìn thấy chỗ của nó → fixed; hết nhưng không nhìn thấy → giữ nguyên, đếm "chưa thấy lại".
 */
export function diffIssues(previous: TrackRow[], current: Issue[], observed: Observed, at: string): Diff {
  const prev = new Map(previous.map(r => [keyOf(r.code, r.url), r]))
  const now = new Map<string, Issue>()
  for (const i of current) if (!now.has(keyOf(i.code, locationOf(i)))) now.set(keyOf(i.code, locationOf(i)), i)

  const rows: TrackRow[] = []
  const newlyFixed: TrackRow[] = []

  for (const [k, i] of now) {
    const old = prev.get(k)
    const base = { severity: i.severity, message: i.message, current: i.current, lastSeen: at, unseenScans: 0 }
    if (!old) {
      rows.push({ code: i.code, path: i.path, url: locationOf(i), ...base, status: 'open', firstSeen: at, fixedAt: null, reopenedAt: null, reopenCount: 0, fixedVia: null, overrideId: null })
    } else if (old.status === 'fixed') {
      rows.push({ ...old, ...base, status: 'reopened', fixedAt: null, reopenedAt: at, reopenCount: old.reopenCount + 1, fixedVia: null, overrideId: null })
    } else {
      rows.push({ ...old, ...base })
    }
  }

  for (const [k, old] of prev) {
    if (now.has(k) || old.status === 'fixed') continue
    if (observable(old, observed)) {
      const fixed: TrackRow = { ...old, status: 'fixed', fixedAt: at, unseenScans: 0, fixedVia: 'ngoai', overrideId: null }
      rows.push(fixed)
      newlyFixed.push(fixed)
    } else {
      rows.push({ ...old, unseenScans: old.unseenScans + 1 })
    }
  }
  return { rows, newlyFixed }
}

export interface OverrideRef { id: string; path: string; field: string; appliedAt: string }

/**
 * Gán "sửa bằng dashboard" cho lỗi vừa hết nếu trang đó đang có bản sửa của dashboard cho đúng trường ấy (`overrides` chỉ gồm bản đang áp dụng).
 * Cố ý KHÔNG so giờ áp dụng với lần cuối thấy lỗi: giờ áp dụng lấy từ đồng hồ database, giờ quét lấy từ đồng hồ máy chạy code, lệch vài giây
 * là gán nhầm; và web thật nhớ tạm tới 1 phút nên lần quét ngay sau khi sửa vẫn còn thấy lỗi.
 */
export function attributeFixes(fixed: TrackRow[], overrides: OverrideRef[]): TrackRow[] {
  return fixed.map(r => {
    const field = overrideFieldOf(r.code)
    if (!field) return r
    const hit = overrides
      .filter(o => o.path === r.path && o.field === field)
      .sort((a, b) => Date.parse(b.appliedAt) - Date.parse(a.appliedAt))[0]
    return hit ? { ...r, fixedVia: 'dashboard', overrideId: hit.id } : r
  })
}

/**
 * Google đã đọc lại trang sau khi sửa chưa. null: không áp dụng (lỗi chưa sửa, hoặc lỗi chung của web).
 * `readAt` null là còn chờ Google đọc lại.
 */
export function googleReread(row: Pick<TrackRow, 'code' | 'status' | 'fixedAt'>, lastCrawlTime: string | null | undefined): { readAt: string | null } | null {
  if (row.status !== 'fixed' || !row.fixedAt || SITE_CODES.has(row.code as IssueCode)) return null
  return { readAt: lastCrawlTime && Date.parse(lastCrawlTime) > Date.parse(row.fixedAt) ? lastCrawlTime : null }
}

export interface Progress {
  fixed: number
  open: number
  reopened: number
  highFixed: number
  highOpen: number
}

export const percentFixed = (fixed: number, open: number) => (fixed + open === 0 ? null : Math.round((fixed / (fixed + open)) * 100))

export function summarize(rows: Pick<TrackRow, 'status' | 'severity'>[]): Progress {
  const p: Progress = { fixed: 0, open: 0, reopened: 0, highFixed: 0, highOpen: 0 }
  for (const r of rows) {
    const isOpen = r.status !== 'fixed'
    if (isOpen) p.open++; else p.fixed++
    if (r.status === 'reopened') p.reopened++
    if (r.severity === 'high') { if (isOpen) p.highOpen++; else p.highFixed++ }
  }
  return p
}
