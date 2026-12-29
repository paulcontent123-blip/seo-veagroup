// Chế độ Tự sửa: chọn những lỗi hệ thống được phép sửa mà không cần người bấm.
import { FIX_VALUE, fixFieldOf, type FixField } from './fixes'
import type { Issue, IssueCode } from './rules'

/** Chỉ những lỗi có đúng một cách sửa đúng (spec 011 mục 4). noindex, canonical trỏ nơi khác… có thể là cố ý nên không tự sửa. */
export const AUTO_CODES: ReadonlySet<IssueCode> = new Set<IssueCode>([
  'canonical_missing', 'canonical_not_https', 'canonical_pagination', 'canonical_to_home', 'og_missing',
])

export interface OverrideHistory { path: string; field: string; status: string; reverted_at: string | null }
export interface AutoFix { path: string; field: FixField; value: string }

/**
 * Trang giống hệt trang khác của web (thay đổi 031 mục 4.4): đặt canonical về chính nó là mời Google lập chỉ mục cả loạt trang trùng,
 * nên máy không sửa canonical ở các trang này. Cần truyền đủ mọi lỗi của web, không lọc trước theo loại.
 */
export const duplicatePaths = (issues: Pick<Issue, 'code' | 'path'>[]): ReadonlySet<string> =>
  new Set(issues.filter(i => i.code === 'content_duplicate').map(i => i.path))

/**
 * Bỏ qua chỗ đang có bản sửa, và chỗ người dùng đã hoàn tác kể từ lúc bật Tự sửa (ý người thắng máy).
 * Tắt rồi bật lại là cho phép sửa lại từ đầu. Trang trùng nội dung thì không sửa canonical.
 */
export function autoFixes(issues: Pick<Issue, 'code' | 'path'>[], history: OverrideHistory[], enabledAt: string): AutoFix[] {
  const since = Date.parse(enabledAt)
  const skip = new Set(history
    .filter(h => h.status === 'applied' || (h.reverted_at !== null && Date.parse(h.reverted_at) >= since))
    .map(h => `${h.path}|${h.field}`))
  const duplicated = duplicatePaths(issues)
  const out = new Map<string, AutoFix>()
  for (const i of issues) {
    const field = AUTO_CODES.has(i.code) ? fixFieldOf(i.code) : null
    const key = `${i.path}|${field}`
    if (field === 'canonical' && duplicated.has(i.path)) continue
    if (field && !skip.has(key))out.set(key, { path: i.path, field, value: FIX_VALUE[field] })
  }
  return [...out.values()]
}
