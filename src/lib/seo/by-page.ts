// Xem lỗi theo từng trang của web (thay đổi 032, bước 1). Hàm thuần: gom lại dữ liệu đã có, không đụng DB.
import type { AppliedRow } from './applied'
import type { PageData } from './parse'
import { SITE_CODES, type Issue, type IssueCode } from './rules'
import { fixWayOf, type FixWay, type TrackRow } from './tracking'

export interface PageRow {
  path: string
  title: string | null
  issues: Issue[]
  high: number
  medium: number
  ways: Record<FixWay, number>
  /** Theo bảng theo dõi: lỗi của trang đã sửa và còn mở. Cả hai bằng 0 khi chưa có dữ liệu. */
  fixed: number
  open: number
}

export const pageHref = (site: string, path: string) => `/audit/${site}/trang?path=${encodeURIComponent(path)}`

/** Đường dẫn cho người đọc: bỏ mã hóa %C3%A1… Chuỗi mã hóa hỏng thì giữ nguyên. */
export const readablePath = (path: string) => { try { return decodeURIComponent(path) } catch { return path } }

const countWays = (issues: Issue[]) => {
  const w: Record<FixWay, number> = { 1: 0, 2: 0, 3: 0 }
  for (const i of issues) w[fixWayOf(i.code)]++
  return w
}

/**
 * Chia lỗi về từng trang. Lỗi của cả web (robots.txt, chứng chỉ, http…) để riêng ở `common`, nên tổng lỗi các trang cộng `common`
 * luôn bằng số lỗi đưa vào. Trang không có lỗi vẫn có một dòng.
 */
export function groupByPage(pages: PageData[], issues: Issue[], tracking: TrackRow[] | null): { rows: PageRow[]; common: Issue[] } {
  const byPath = new Map<string, { title: string | null; issues: Issue[] }>()
  for (const p of pages) if (!byPath.has(p.path)) byPath.set(p.path, { title: p.title, issues: [] })
  const common: Issue[] = []
  for (const i of issues) {
    const page = SITE_CODES.has(i.code) ? undefined : byPath.get(i.path)
    if (page) page.issues.push(i); else common.push(i)
  }
  const progress = new Map<string, { fixed: number; open: number }>()
  for (const r of tracking ?? []) {
    if (SITE_CODES.has(r.code as IssueCode)) continue
    const p = progress.get(r.path) ?? { fixed: 0, open: 0 }
    if (r.status === 'fixed') p.fixed++; else p.open++
    progress.set(r.path, p)
  }
  const rows = [...byPath].map(([path, p]) => {
    const high = p.issues.filter(i => i.severity === 'high').length
    return { path, title: p.title, issues: p.issues, high, medium: p.issues.length - high, ways: countWays(p.issues), ...(progress.get(path) ?? { fixed: 0, open: 0 }) }
  })
  return { rows: rows.sort((a, b) => b.high - a.high || b.medium - a.medium || a.path.localeCompare(b.path)), common }
}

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
