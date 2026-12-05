import { redirect } from 'next/navigation'
import { supabaseConfigured } from '@/lib/supabase/server'
import { getSessionProfile } from '@/lib/users/session'

export const dynamic = 'force-dynamic'

// Không kiểm must_change_password ở đây (đây chính là trang để đổi), chỉ kiểm phiên và trạng thái.
export default async function AccountLayout({ children }: { children: React.ReactNode }) {
  if (!supabaseConfigured()) redirect('/')
  const me = await getSessionProfile()
  if (!me) redirect('/login')
  if (me.status !== 'active') redirect('/auth/signout?reason=disabled')
  return <main className="grid min-h-screen place-items-center p-4">{children}</main>
}
