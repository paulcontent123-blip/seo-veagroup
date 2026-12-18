import type { SessionProfile } from './session'

/** Nơi phải chuyển người dùng tới trước khi vào dashboard, hoặc null nếu được vào. Thứ tự: đăng nhập, tài khoản hoạt động, đổi mật khẩu. */
export function sessionRedirect(me: Pick<SessionProfile, 'status' | 'mustChangePassword'> | null): string | null {
  if (!me) return '/login'
  if (me.status !== 'active') return '/auth/signout?reason=disabled'
  if (me.mustChangePassword) return '/account/password'
  return null
}
