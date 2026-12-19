import 'server-only'
import { cache } from 'react'
import { timed } from '../perf'
import { createClient } from '../supabase/server'
import type { Role, Status } from './rules'

export interface SessionProfile {
  userId: string
  email: string
  role: Role
  status: Status
  mustChangePassword: boolean
}

/** Phiên hiện tại kèm hồ sơ (đọc bằng phiên của chính người dùng, RLS cho phép đọc dòng của mình). Mỗi lần mở trang chỉ hỏi một lần. */
export const getSessionProfile = cache(async (): Promise<SessionProfile | null> => {
  const sb = await createClient()
  const { data: { user } } = await timed('session.getUser', () => sb.auth.getUser()) // xác thực với server Supabase
  if (!user) return null
  const { data } = await timed('session.profiles', async () => sb.from('profiles').select('role, status, must_change_password').eq('id', user.id).maybeSingle())
  if (!data) return null
  return {
    userId: user.id,
    email: user.email ?? '',
    role: data.role as Role,
    status: data.status as Status,
    mustChangePassword: Boolean(data.must_change_password),
  }
})

/** Dùng ở đầu mọi server action quản trị. Không dựa vào việc ẩn nút trên giao diện. */
export async function requireAdmin(): Promise<{ ok: true; me: SessionProfile } | { ok: false; error: string }> {
  const me = await getSessionProfile()
  if (!me || me.status !== 'active') return { ok: false, error: 'Chưa đăng nhập hoặc tài khoản đã bị vô hiệu hóa' }
  if (me.role !== 'admin') return { ok: false, error: 'Không có quyền thực hiện thao tác này' }
  return { ok: true, me }
}
