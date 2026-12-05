import Link from 'next/link'
import { Panel } from '@/components/ui'
import { supabaseConfigured } from '@/lib/supabase/server'
import { getSessionProfile } from '@/lib/users/session'

export default async function Page() {
  const me = supabaseConfigured() ? await getSessionProfile() : null
  return (
    <div className="space-y-4">
      <h1 className="text-lg font-bold">Settings</h1>
      <Panel title="Người dùng" sub="Tạo tài khoản, cấp quyền, đặt lại mật khẩu (chỉ quản trị viên)">
        <div className="p-4 text-sm">
          {me?.role === 'admin'
            ? <Link href="/settings/users" className="font-semibold text-accent hover:underline">Quản lý người dùng →</Link>
            : <span className="text-muted">Chỉ quản trị viên mới quản lý được người dùng.</span>}
        </div>
      </Panel>
      <p className="text-xs text-muted">Cấu hình ngưỡng cảnh báo, kết nối và GA4 thuộc các giai đoạn P3–P5 trong ROADMAP.</p>
    </div>
  )
}
