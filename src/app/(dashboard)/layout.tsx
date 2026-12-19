import { Sidebar } from '@/components/Sidebar'
import { Topbar } from '@/components/Topbar'
import { Toaster } from '@/components/toast'
import { SourceBanner } from '@/components/ui'
import { fmtDate, fmtDateTime } from '@/lib/format'
import { TASKS_ENABLED } from '@/lib/features'
import { getRepo } from '@/lib/repo'
import { STALE_SYNC_HOURS, syncIsStale } from '@/lib/views'
import { redirect } from 'next/navigation'
import { logInstanceAge, perfPage } from '@/lib/perf'
import { supabaseConfigured } from '@/lib/supabase/server'
import { getSessionProfile } from '@/lib/users/session'
import { sessionRedirect } from '@/lib/users/redirect'

export const dynamic = 'force-dynamic'
export const maxDuration = 60   // nút Sync chạy đồng bộ + kiểm tra uptime

async function DashboardLayout({ children }: { children: React.ReactNode }) {
  logInstanceAge()
  const repo = await getRepo()
  // Phiên và các truy vấn repo chạy cùng lúc; việc chuyển hướng quyết định sau khi có phiên.
  const configured = supabaseConfigured()
  const sessionP = configured ? getSessionProfile() : null
  const dataP = Promise.all([repo.sourceKind(), repo.alerts(), repo.lastSync(), repo.listDomains()])
  const taskCountP = TASKS_ENABLED && sessionP && repo.tasksSupported
    ? sessionP.then(me => (me && me.status === 'active' ? repo.openTaskCount(me.userId) : 0))
    : Promise.resolve(0)
  // Nếu phải chuyển hướng thì các lời hứa còn dang dở không được thành lỗi chưa xử lý.
  void dataP.catch(() => {}); void taskCountP.catch(() => {})

  let user = 'Chế độ dev (chưa cấu hình đăng nhập)'
  let isAdmin = false
  let authed = false
  if (sessionP) {
    const me = await sessionP
    const to = sessionRedirect(me)
    if (to) redirect(to)
    user = me!.email
    isAdmin = me!.role === 'admin'
    authed = true
  }

  const [kind, alerts, last, domains] = await dataP
  // Số trên menu Alerts: mọi cảnh báo đang mở; đỏ nếu mà người này chưa xem (AlertBadge lọc ở trình duyệt).
  const urgent = alerts.filter(a => a.status !== 'resolved')
  const taskCount = await taskCountP

  const nav = { domainCount: domains.length, urgentAlerts: urgent.map(a => ({ id: a.id, severity: a.severity })), taskCount, userLabel: user, isAdmin, canSignOut: authed }

  return (
    <div className="flex min-h-screen">
      <Sidebar {...nav} />
      <div className="min-w-0 flex-1">
        <Toaster />
        <Topbar canSync={authed && isAdmin} nav={nav} />
        <SourceBanner kind={kind} />
        {syncIsStale(last) && (
          <p role="status" className="border-b border-warn/30 bg-warn/10 px-5 py-2 text-xs text-warn">
            Số liệu có thể đã cũ: {last ? `hơn ${STALE_SYNC_HOURS} giờ chưa đồng bộ thành công (lần cuối ${fmtDateTime(last)})` : 'chưa có lần đồng bộ nào thành công'}.
          </p>
        )}
        <main className="mx-auto max-w-7xl space-y-4 p-4 md:p-6">
          {/* Đặt đầu trang: người xem biết số liệu mới đến đâu trước khi đọc số. */}
          <p className="text-right text-[11px] text-muted">
            Dữ liệu đến ngày {fmtDate(repo.dataEnd())} (Search Console trễ khoảng 3 ngày)
            {last ? ` · đồng bộ lần cuối ${fmtDateTime(last)}` : ' · chưa có lần đồng bộ nào'}
          </p>
          {children}
        </main>
      </div>
    </div>
  )
}

export default perfPage('layout', DashboardLayout)
