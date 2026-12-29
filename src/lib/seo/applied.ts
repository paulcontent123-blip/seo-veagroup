// Sửa đổi đang áp dụng của một web (dùng chung cho trang Audit từng web và trang chi tiết loại lỗi).
import type { SupabaseClient } from '@supabase/supabase-js'

export interface AppliedRow { id: string; path: string; field: string; value: string; original: string | null; applied_at: string; applied_by: string | null; batch_id?: string | null }

/** Sửa đổi đang áp dụng. Chưa chạy migration batch_id thì đọc không có cột đó (trang vẫn chạy, chỉ chưa gom được theo đợt). */
export async function loadApplied(sb: SupabaseClient, site: string): Promise<AppliedRow[]> {
  const cols = 'id, path, field, value, original, applied_at, applied_by'
  const q = (c: string) => sb.from('seo_overrides').select(c).eq('site', site).eq('status', 'applied').order('applied_at', { ascending: false })
  const withBatch = await q(`${cols}, batch_id`)
  if (!withBatch.error) return (withBatch.data ?? []) as unknown as AppliedRow[]
  const plain = await q(cols)
  if (plain.error) throw new Error(`Không đọc được danh sách sửa đổi đang áp dụng: ${plain.error.message}`)
  return (plain.data ?? []) as unknown as AppliedRow[]
}
