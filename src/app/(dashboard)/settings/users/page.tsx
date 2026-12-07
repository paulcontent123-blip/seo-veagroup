import { Panel } from '@/components/ui'
import { supabaseConfigured, createClient } from '@/lib/supabase/server'
import { getSessionProfile } from '@/lib/users/session'
import { CreateUsersForm, MemberRow } from './components'
import { fmtDateTime } from '@/lib/format'

export const dynamic = 'force-dynamic'

export default async function UsersPage() {
  if (!supabaseConfigured()) {
    return <Panel title="Người dùng"><p className="p-4 text-sm text-muted">Cần cấu hình Supabase để quản lý người dùng.</p></Panel>
  }
  const me = await getSessionProfile()
  if (me?.role !== 'admin') {
    return <Panel title="Người dùng"><p className="p-4 text-sm text-bad">Không có quyền. Chỉ quản trị viên mới xem được trang này.</p></Panel>
  }

  const sb = await createClient()
  const { data, error } = await sb.from('profiles')
    .select('id, email, full_name, role, status, must_change_password, last_sign_in_at, created_at')
    .order('created_at')
  if (error) return <Panel title="Người dùng"><p className="p-4 text-sm text-bad">Không đọc được danh sách: {error.message}</p></Panel>
  const members = data ?? []
  const activeAdmins = members.filter(m => m.role === 'admin' && m.status === 'active').length

  return (
    <div className="space-y-4">
      <h1 className="sr-only">Người dùng</h1>
      <Panel title={`Thành viên (${members.length})`} sub={`${activeAdmins} quản trị viên đang hoạt động`}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-[11px] uppercase tracking-wide text-muted">
              <tr><th className="px-4 py-2">Email</th><th className="px-2">Vai trò</th><th className="px-2">Trạng thái</th><th className="px-2">Đăng nhập gần nhất</th><th className="px-2">Mật khẩu</th><th className="px-4" /></tr>
            </thead>
            <tbody>
              {members.map(m => (
                <MemberRow key={m.id} isSelf={m.id === me.userId} m={{
                  id: m.id, email: m.email, role: m.role, status: m.status,
                  mustChange: m.must_change_password,
                  lastSignIn: m.last_sign_in_at ? fmtDateTime(m.last_sign_in_at) : null,
                }} />
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      <Panel title="Tạo tài khoản" sub="Bạn đặt mật khẩu ban đầu và gửi cho người dùng qua kênh riêng. Họ sẽ phải đổi ở lần đăng nhập đầu.">
        <CreateUsersForm />
      </Panel>
    </div>
  )
}
