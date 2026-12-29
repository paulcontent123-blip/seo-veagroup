import 'server-only'
import { createAdminClient } from '../supabase/admin'
import type { Role } from './rules'
import { provisionUser } from './provision'

/**
 * Mọi thao tác dùng service role (auth.admin) nằm ở đây. CHỈ gọi sau khi requireAdmin() thành công.
 * Mật khẩu chỉ đi qua hàm này rồi bỏ: không ghi log, không lưu, không đưa vào audit_log.
 */

export function createAuthUser(email: string, password: string, role: Role): Promise<{ id: string } | { error: string }> {
  // Ghi dòng chờ `pending_users` rồi mới tạo user; trigger DB chỉ chấp nhận email có dòng chờ (xem provision.ts).
  return provisionUser(createAdminClient(), email, password, role)
}

export async function setAuthPassword(userId: string, password: string): Promise<{ error?: string }> {
  const sb = createAdminClient()
  const { error } = await sb.auth.admin.updateUserById(userId, { password })
  if (error) return { error: error.message }
  const { error: e2 } = await sb.from('profiles').update({ must_change_password: true }).eq('id', userId)
  return e2 ? { error: e2.message } : {}
}

/** Chặn/bỏ chặn đăng nhập và làm mới token ở tầng Auth (bổ sung cho RLS khi vô hiệu hóa). */
export async function setAuthBan(userId: string, banned: boolean): Promise<{ error?: string }> {
  const { error } = await createAdminClient().auth.admin.updateUserById(userId, { ban_duration: banned ? '876000h' : 'none' })
  return error ? { error: error.message } : {}
}

export async function clearMustChange(userId: string): Promise<{ error?: string }> {
  const { error } = await createAdminClient().from('profiles').update({ must_change_password: false }).eq('id', userId)
  return error ? { error: error.message } : {}
}

export async function touchSignIn(userId: string): Promise<void> {
  await createAdminClient().from('profiles').update({ last_sign_in_at: new Date().toISOString() }).eq('id', userId)
}

/** Ghi audit_log (service role, vì không có policy ghi cho người dùng). `diff` KHÔNG được chứa mật khẩu hay dữ liệu nhạy cảm. */
/** `actorId` null: việc do lịch tự chạy, không có người thực hiện. */
export async function writeAuditLog(actorId: string | null, action: string, entity: string, entityId: string, diff: Record<string, unknown>): Promise<void> {
  await createAdminClient().from('audit_log').insert({ actor_id: actorId, action, entity, entity_id: entityId, diff })
}

export const writeAudit = (actorId: string, action: string, entityId: string, diff: Record<string, unknown>) =>
  writeAuditLog(actorId, action, 'profile', entityId, diff)
