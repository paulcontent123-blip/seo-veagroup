import { NextResponse } from 'next/server'
import { createClient, supabaseConfigured } from '@/lib/supabase/server'

async function signOut(request: Request, reason?: string) {
  const { origin } = new URL(request.url)
  if (supabaseConfigured()) await (await createClient()).auth.signOut()
  return NextResponse.redirect(`${origin}/login${reason ? `?error=${reason}` : ''}`, { status: 303 })
}

// Nút "Đăng xuất" gửi POST. GET chỉ dùng cho layout khi phát hiện tài khoản bị vô hiệu hóa.
export const POST = (request: Request) => signOut(request)
export async function GET(request: Request) {
  const reason = new URL(request.url).searchParams.get('reason')
  return signOut(request, reason === 'disabled' ? 'disabled' : undefined)
}
