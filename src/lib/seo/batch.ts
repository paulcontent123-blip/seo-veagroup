// Sửa hàng loạt (thay đổi 017): chọn các trang cần sửa trong một đợt cho một loại lỗi.
// Hàm thuần; danh sách trang luôn do máy chủ tự lấy từ lần quét gần nhất, không nhận từ trình duyệt.
import { duplicatePaths } from './auto'
import { fixFieldOf, pathAllowed, type FixField } from './fixes'
import type { Issue } from './rules'

/** Tối đa số trang mỗi đợt: trang chỉ chạy tối đa 60 giây, và nếu sai thì thiệt hại nhỏ. Nhiều hơn thì bấm thêm đợt nữa. */
export const BATCH_CAP = 25

export interface BatchPlan {
  field: FixField
  /** Các trang sẽ sửa trong đợt này, kèm giá trị gốc (để hoàn tác biết trước đó là gì). */
  items: { path: string; original: string | null }[]
  /** Số trang còn lại sau đợt này (khi vượt giới hạn). */
  remaining: number
  /** Tổng số trang còn cần sửa của loại lỗi này (đợt này + còn lại). */
  total: number
}

/**
 * Trả null nếu loại lỗi này không sửa một lần bấm được (tiêu đề, mô tả cần nhập nội dung nên không làm hàng loạt).
 * Bỏ trang đã có bản sửa cùng trường, trang lặp trong danh sách, và đường dẫn không hợp lệ.
 * Sửa canonical còn bỏ trang trùng nội dung, nên `issues` phải là mọi lỗi của web.
 */
export function planBatch(
  site: string,
  issues: Pick<Issue, 'code' | 'path' | 'current'>[],
  applied: { path: string; field: string }[],
  code: string,
  cap = BATCH_CAP,
): BatchPlan | null {
  const field = fixFieldOf(code)
  if (!field) return null
  const done = new Set(applied.filter(a => a.field === field).map(a => a.path))
  const seen = new Set<string>(field === 'canonical' ? duplicatePaths(issues) : [])
  const todo: BatchPlan['items'] = []
  for (const i of issues) {
    if (i.code !== code || seen.has(i.path)) continue
    seen.add(i.path)
    if (!done.has(i.path) && pathAllowed(site, i.path)) todo.push({ path: i.path, original: i.current ? i.current.slice(0, 1000) : null })
  }
  return { field, items: todo.slice(0, cap), remaining: Math.max(0, todo.length - cap), total: todo.length }
}
