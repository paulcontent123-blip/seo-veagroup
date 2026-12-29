// Thay sửa đổi đang áp dụng của một (web, trang, trường) bằng bản mới. supabase-js trả lỗi trong `error`, không ném.
import type { SupabaseClient } from '@supabase/supabase-js'

export interface NewOverride { site: string; path: string; field: string; value: string; original: string | null; userId: string }

/**
 * DB chỉ cho một bản applied mỗi (site, path, field) nên phải đóng bản cũ trước rồi mới ghi bản mới.
 * Ghi bản mới lỗi thì khôi phục bản cũ; khôi phục cũng lỗi thì nói rõ trang nào đang mất sửa đổi.
 */
export async function replaceOverride(sb: SupabaseClient, o: NewOverride): Promise<{ id: string } | { error: string }> {
  const { site, path, field, value } = o
  const closed = await sb.from('seo_overrides').update({ status: 'reverted', reverted_at: new Date().toISOString() })
    .eq('site', site).eq('path', path).eq('field', field).eq('status', 'applied').select('id, original')
  if (closed.error) return { error: `Chưa sửa được, không đóng được bản đang áp dụng: ${closed.error.message}` }
  const prev = (closed.data ?? []) as { id: string; original: string | null }[]

  const { data, error } = await sb.from('seo_overrides').insert({
    site, path, field, value, original: prev.length ? prev[0].original : o.original, applied_by: o.userId,
  }).select('id').single()
  if (!error && data) return { id: String(data.id) }

  const why = /check constraint/i.test(error?.message ?? '')
    ? 'Database chưa nhận loại sửa này. Cần chạy file SQL 20261215000001_seo_fixes.sql.'
    : error?.message ?? 'Không áp dụng được'
  if (!prev.length) return { error: why }

  const back = await sb.from('seo_overrides').update({ status: 'applied', reverted_at: null }).in('id', prev.map(p => p.id)).select('id')
  if (!back.error && back.data?.length) return { error: `${why} (bản cũ đã được giữ lại)` }
  if (back.error?.code === '23505') {
    return { error: `${why}. Trang ${path} của ${site} đã có một bản khác đang áp dụng (${field}), bản cũ không được khôi phục. Kiểm tra mục "Đang áp dụng".` }
  }
  return { error: `TRANG ${path} CỦA ${site} ĐANG MẤT SỬA ĐỔI (${field}): ghi bản mới lỗi và không khôi phục được bản cũ. Hãy sửa lại trang này. Lỗi: ${why}` }
}
