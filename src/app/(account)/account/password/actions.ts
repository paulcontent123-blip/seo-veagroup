'use server'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { clearMustChange, writeAudit } from '@/lib/users/admin-api'
import { validatePassword } from '@/lib/users/password'
import { getSessionProfile } from '@/lib/users/session'

export type PwState = { error: string } | null

export async function changePassword(_prev: PwState, fd: FormData): Promise<PwState> {
  const me = await getSessionProfile()
  if (!me || me.status !== 'active') return { error: 'Phiên đăng nhập không hợp lệ' }
  const current = String(fd.get('current') ?? '')
  const next = String(fd.get('next') ?? '')
  const confirm = String(fd.get('confirm') ?? '')

  if (next !== confirm) return { error: 'Mật khẩu xác nhận không khớp' }
  if (next === current) return { error: 'Mật khẩu mới phải khác mật khẩu hiện tại' }
  const bad = validatePassword(next, me.email)
  if (bad) return { error: bad }

  const sb = await createClient()
  const verify = await sb.auth.signInWithPassword({ email: me.email, password: current })
  if (verify.error) return { error: 'Mật khẩu hiện tại không đúng' }

  const { error } = await sb.auth.updateUser({ password: next })
  if (error) return { error: error.message }
  const cleared = await clearMustChange(me.userId)
  if (cleared.error) return { error: 'Đã đổi mật khẩu nhưng chưa cập nhật được trạng thái. Hãy thử lại.' }
  await writeAudit(me.userId, 'user.change_password', me.userId, { email: me.email })
  redirect('/')
}
