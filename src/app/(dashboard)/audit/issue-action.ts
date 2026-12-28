// Quyết định một lỗi hiện ô nhập, nút Sửa hay chỉ bản nháp. Dùng chung cho trang loại lỗi và trang chi tiết của một trang.
import { fixFieldOf, fixPreview } from '@/lib/seo/fixes'
import type { PageData } from '@/lib/seo/parse'
import type { Issue } from '@/lib/seo/rules'
import { suggestDescription, suggestTitle } from '@/lib/seo/suggest'

/** `shown` nhớ các (trang, trường) đã có ô: một trang vừa "quá dài" vừa "trùng" tiêu đề thì chỉ cần một ô nhập. */
export function issueAction(i: Issue, page: PageData | undefined, o: { brand: string; canEdit: boolean; shown: Set<string> }) {
  const suggestion = page && i.field === 'title' ? suggestTitle(page, o.brand) : page && i.field === 'description' ? suggestDescription(page, o.brand) : null
  const formKey = `${i.path}|${i.field}`
  const form = !!page && o.canEdit && !!i.field && !!suggestion && !o.shown.has(formKey)
    ? { field: i.field, suggestion, original: i.field === 'title' ? page.title : page.description } : null
  if (form) o.shown.add(formKey)
  const fixKey = `${i.path}|${fixFieldOf(i.code)}`
  const preview = page && o.canEdit && fixFieldOf(i.code) && !o.shown.has(fixKey) ? fixPreview(i, page.title) : null
  if (preview) o.shown.add(fixKey)
  return { suggestion, form, preview }
}
