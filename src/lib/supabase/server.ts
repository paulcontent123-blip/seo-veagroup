import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'

export const supabaseConfigured = () =>
  Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)

/** Client phía server, chạy với phiên của người dùng nên RLS có hiệu lực. */
export async function createClient() {
  const cookieStore = await cookies() // Next 15: cookies() là bất đồng bộ
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll(list) {
          try { list.forEach(({ name, value, options }) => cookieStore.set(name, value, options)) }
          catch { /* gọi từ Server Component: middleware sẽ làm mới phiên */ }
        },
      },
    },
  )
}
