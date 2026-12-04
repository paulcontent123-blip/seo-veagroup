import { Sidebar } from '@/components/Sidebar'
import { SourceBanner } from '@/components/ui'
import { fmtDate } from '@/lib/format'
import { getRepo } from '@/lib/repo'
import { createClient, supabaseConfigured } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const repo = await getRepo()
  const [kind, alerts, last] = await Promise.all([repo.sourceKind(), repo.alerts(), repo.lastSync()])
  const critical = alerts.filter(a => a.severity === 'critical' && a.status === 'open').length

  let user = 'Chế độ dev (chưa cấu hình đăng nhập)'
  if (supabaseConfigured()) {
    const { data } = await (await createClient()).auth.getUser()
    user = data.user?.email ?? ''
  }

  return (
    <div className="flex min-h-screen">
      <Sidebar criticalCount={critical} userLabel={user} />
      <div className="min-w-0 flex-1">
        <SourceBanner kind={kind} />
        <main className="mx-auto max-w-7xl space-y-4 p-4 md:p-6">
          {children}
          <p className="pt-2 text-center text-[11px] text-muted">
            Dữ liệu đến ngày {fmtDate(repo.dataEnd())} (Search Console trễ khoảng 3 ngày)
            {last ? ` · đồng bộ lần cuối ${new Date(last).toLocaleString('vi-VN')}` : ' · chưa có lần đồng bộ nào'}
          </p>
        </main>
      </div>
    </div>
  )
}
