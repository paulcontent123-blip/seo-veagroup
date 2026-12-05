'use server'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { createClient, supabaseConfigured } from '@/lib/supabase/server'
import { touchSignIn } from '@/lib/users/admin-api'

export type LoginState = { error: string } | null

const schema = z.object({ email: z.email(), password: z.string().min(1).max(200) })
const GENERIC = 'Email hoặc mật khẩu không đúng'
const DISABLED = 'Tài khoản đã bị vô hiệu hóa. Hãy liên hệ quản trị viên.'

export async function signIn(_prev: LoginState, fd: FormData): Promise<LoginState> {
  if (!supabaseConfigured()) return { error: 'Chưa cấu hình Supabase' }
  const parsed = schema.safeParse({ email: String(fd.get('email') ?? '').trim().toLowerCase(), password: fd.get('password') })
  if (!parsed.success) return { error: GENERIC }

  const sb = await createClient()
  const { data, error } = await sb.auth.signInWithPassword(parsed.data)
  // Cùng một thông báo cho sai email và sai mật khẩu để không lộ email nào tồn tại.
  if (error || !data.user) {
    if (error?.code === 'user_banned') return { error: DISABLED }
    if (error?.status === 429) return { error: 'Thử quá nhiều lần. Hãy đợi một lúc rồi thử lại.' }
    return { error: GENERIC }
  }

  const { data: profile } = await sb.from('profiles').select('status').eq('id', data.user.id).maybeSingle()
  if (!profile || profile.status !== 'active') {
    await sb.auth.signOut()
    return { error: DISABLED }
  }
  try { await touchSignIn(data.user.id) } catch { /* không chặn đăng nhập nếu thiếu service role */ }
  redirect('/')
}
