// Lọc, gom nhóm, đếm cho trang audit một web (thay đổi 032, mục 4.8). Hàm thuần, chạy được trên trình duyệt:
// máy chủ gọi `viewData` để rút gọn dữ liệu, trình duyệt gọi `siteView` mỗi khi đổi bộ lọc.
import { assignIssues, pageBases, type PageBase } from './by-page'
import type { PageData } from './parse'
import { ISSUE_LABEL, SITE_CODES, type Issue, type IssueCode, type IssueSeverity } from './rules'
import { fixWayOf, type FixWay, type TrackRow } from './tracking'

export interface ViewFilter {
  byPage: boolean
  sev: '' | 'fix' | 'high' | 'medium'
  way: FixWay | null
}

/** Đọc bộ lọc trên địa chỉ. Giá trị lạ coi như không lọc. */
export function parseView(q: { get(name: string): string | null }): ViewFilter {
  const sev = q.get('sev')
  const way = Number(q.get('way') ?? '')
  return {
    byPage: q.get('view') === 'trang',
    sev: sev === 'fix' || sev === 'high' || sev === 'medium' ? sev : '',
    way: way === 1 || way === 2 || way === 3 ? way : null,
  }
}

/** Đường dẫn giữ nguyên bộ lọc đang chọn, chỉ đổi phần được nêu. */
export function viewHref(site: string, current: ViewFilter, change: Partial<ViewFilter>): string {
  const { sev, way, byPage } = { ...current, ...change }
  const q = new URLSearchParams()
  if (sev) q.set('sev', sev)
  if (way) q.set('way', String(way))
  if (byPage) q.set('view', 'trang')
  return q.size ? `/audit/${site}?${q}` : `/audit/${site}`
}

export interface ViewIssue {
  code: IssueCode
  severity: IssueSeverity
  path: string
  /** Chỉ có ở lỗi chung của web (bảng từng trang hiện nguyên câu); lỗi của trang để trống. */
  message: string
}

/** Đúng những gì hai bảng cần: không có chữ của trang, giá trị hiện tại hay địa chỉ đầy đủ. */
export interface ViewData {
  issues: ViewIssue[]
  pages: PageBase[]
  /** Số trang đã quét. */
  scanned: number
  /** Loại lỗi có nút Sửa hoặc ô nhập trên web này. */
  fixableCodes: IssueCode[]
  /** Tiến độ từng loại lỗi, lấy từ bảng theo dõi. */
  progress: Partial<Record<string, { fixed: number; open: number }>>
}

export function viewData(pages: PageData[], issues: Issue[], tracking: TrackRow[] | null, fixableCodes: IssueCode[]): ViewData {
  const paths = new Set(pages.map(p => p.path))
  const progress: ViewData['progress'] = {}
  for (const r of tracking ?? []) {
    const p = (progress[r.code] ??= { fixed: 0, open: 0 })
    if (r.status === 'fixed') p.fixed++; else p.open++
  }
  return {
    issues: issues.map(({ code, severity, path, message }) => ({ code, severity, path, message: SITE_CODES.has(code) || !paths.has(path) ? message : '' })),
    pages: pageBases(pages, tracking),
    scanned: pages.length,
    fixableCodes,
    progress,
  }
}

const SEV_RANK: Record<IssueSeverity, number> = { high: 0, medium: 1, low: 2 }

export function siteView(data: ViewData, { sev, way }: ViewFilter) {
  const { issues } = data
  const fixable = new Set(data.fixableCodes)
  const fixables = issues.filter(i => fixable.has(i.code))
  const base = (sev === 'fix' ? fixables : issues).filter(i => !way || fixWayOf(i.code) === way)
  const list = sev && sev !== 'fix' ? base.filter(i => (sev === 'high') === (i.severity === 'high')) : base
  const high = issues.filter(i => i.severity === 'high').length
  const wayCount: Record<FixWay, number> = { 1: 0, 2: 0, 3: 0 }
  for (const i of issues) wayCount[fixWayOf(i.code)]++
  // Gom theo loại lỗi: cách sửa giống nhau cho mọi trang. Nhóm nặng và nhiều trang lên trước.
  const groups = [...list.reduce((m, i) => m.set(i.code, [...(m.get(i.code) ?? []), i]), new Map<IssueCode, ViewIssue[]>())]
    .map(([code, items]) => ({ code, count: items.length, severity: items.reduce((w, i) => (SEV_RANK[i.severity] < SEV_RANK[w] ? i.severity : w), items[0].severity) }))
    .sort((a, b) => SEV_RANK[a.severity] - SEV_RANK[b.severity] || b.count - a.count)
  // Cách xem "Từng trang": cùng danh sách lỗi đã lọc, nên tổng luôn khớp với cách xem theo loại lỗi.
  const paged = assignIssues(data.pages, list)
  const filtered = !!sev || !!way
  return {
    total: issues.length,
    high,
    medium: issues.length - high,
    fixCount: fixables.length,
    wayCount,
    listCount: list.length,
    groups,
    pageRows: paged.rows.filter(p => !filtered || p.issues.length > 0).map(({ issues: own, ...p }) => ({ ...p, count: own.length })),
    common: paged.common.map(i => ({ code: i.code, label: ISSUE_LABEL[i.code], message: i.message })),
  }
}
