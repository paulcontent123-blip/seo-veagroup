import type { SupabaseClient } from '@supabase/supabase-js'
import type { Role } from './rules'

/**
 * Tạo tài khoản qua Supabase Auth theo cách DB chấp nhận: ghi dòng chờ vào `pending_users` trước,
 * rồi gọi auth.admin.createUser (trigger trên auth.users chỉ nhận email có dòng chờ).
 * `sb` PHẢI là client service role. Không import 'server-only' để script bootstrap dùng chung được.
 */
export async function provisionUser(
  sb: SupabaseClient, email: string, password: string, role: Role,
): Promise<{ id: string } | { error: string }> {
  const e = email.trim().toLowerCase()
  const { error: pe } = await sb.from('pending_users').upsert(
    { email: e, role, must_change_password: true, created_at: new Date().toISOString() },
    { onConflict: 'email' },
  )
  if (pe) return { error: `Không chuẩn bị được tài khoản: ${pe.message}` }

  const { data, error } = await sb.auth.admin.createUser({
    email: e, password, email_confirm: true,
    app_metadata: { provisioned_by_admin: true, role },
  })
  // Thành công thì trigger đã xóa dòng chờ; thất bại thì xóa ở đây để không để lại "giấy phép" dở dang.
  await sb.from('pending_users').delete().eq('email', e)

  if (error || !data.user) {
    const msg = error?.message ?? 'Không tạo được tài khoản'
    return { error: /already|registered|exists/i.test(msg) ? 'Email đã tồn tại' : msg }
  }
  return { id: data.user.id }
}
