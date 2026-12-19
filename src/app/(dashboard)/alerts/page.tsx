import Link from 'next/link'
import { Panel, SeverityBadge } from '@/components/ui'
import { OpenAlerts } from './OpenAlerts'
import { TASKS_ENABLED } from '@/lib/features'
import { getRepo } from '@/lib/repo'
import { getSessionProfile } from '@/lib/users/session'
import type { AlertRow, AlertStatus, Severity } from '@/lib/types'
import { AlertActions } from './AlertActions'
import { fmtDateTime } from '@/lib/format'
import { perfPage } from '@/lib/perf'

type SP = Promise<Record<string, string | string[] | undefined>>
const SEV_FILTERS: [string, string][] = [['', 'Tất cả'], ['critical', '🔴 Critical'], ['high', '🟠 High'], ['medium', '🟡 Medium']]
const TABS: [AlertStatus, string][] = [['open', 'Đang mở'], ['acked', 'Đã xác nhận'], ['resolved', 'Đã xử lý']]
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? ''
const when = (iso: string) => fmtDateTime(iso)

function Meta({ a }: { a: AlertRow }) {
  if (a.status === 'resolved') {
    return <span>{a.resolvedAt ? `${a.resolvedByPerson ? 'Admin đánh dấu đã xử lý' : 'Hệ thống tự đóng (số liệu đã hồi phục)'} lúc ${when(a.resolvedAt)}` : 'Đã đóng'}</span>
  }
  return <span>Phát hiện {when(a.createdAt)}{a.status === 'acked' && a.ackedAt ? ` · đã xác nhận ${when(a.ackedAt)}` : ''}</span>
}

async function AlertsPage({ searchParams }: { searchParams: SP }) {
  // Không bật xử lý cảnh báo: chỉ liệt kê cảnh báo cần giải quyết, cùng dòng với trang Audit.
  if (!TASKS_ENABLED) return <OpenAlerts />
  const sp = await searchParams
  const tab = (TABS.find(([v]) => v === one(sp.status))?.[0] ?? 'open') as AlertStatus
  const sev = one(sp.sev)

  const repo = await getRepo()
  const [me, all] = await Promise.all([
    repo.tasksSupported ? getSessionProfile() : null,
    repo.alerts(['open', 'acked', 'resolved']),
  ])
  const canAct = me?.role === 'admin' && me.status === 'active'
  // Ẩn xử lý cảnh báo: như demo, chỉ một danh sách cảnh báo còn hiệu lực.
  const inTab = all.filter(a => (TASKS_ENABLED ? a.status === tab : a.status !== 'resolved'))
  const list = sev ? inTab.filter(a => a.severity === (sev as Severity)) : inTab
  const href = (o: { status?: string; sev?: string }) => {
    const q = new URLSearchParams()
    const s = o.status ?? tab, v = o.sev ?? sev
    if (s !== 'open') q.set('status', s)
    if (v) q.set('sev', v)
    return q.size ? `/alerts?${q}` : '/alerts'
  }

  return (
    <>
      <h1 className="sr-only">Alerts</h1>
      {TASKS_ENABLED && <div className="flex flex-wrap gap-2 border-b border-line text-sm">
        {TABS.map(([v, l]) => (
          <Link key={v} href={href({ status: v })}
            className={`-mb-px border-b-2 px-3 py-2 ${tab === v ? 'border-accent font-semibold text-accent' : 'border-transparent text-muted hover:text-fg'}`}>
            {l} ({all.filter(a => a.status === v).length})
          </Link>
        ))}
      </div>}
      <div className="flex flex-wrap gap-2 text-xs">
        {SEV_FILTERS.map(([v, l]) => (
          <Link key={v} href={href({ sev: v })}
            className={`rounded-lg border px-3 py-1.5 ${sev === v ? 'border-accent bg-accent/15 font-semibold text-accent' : 'border-line text-muted hover:text-fg'}`}>
            {l} ({v ? inTab.filter(a => a.severity === v).length : inTab.length})
          </Link>
        ))}
      </div>
      <p className="text-xs"><Link href="/audit?tab=rules#canh-bao" className="text-accent hover:underline">Xem quy tắc cảnh báo ⓘ</Link></p>
      <Panel>
        {list.length === 0 ? (
          <p className="p-8 text-center text-sm text-muted">Không có cảnh báo nào.</p>
        ) : (
          <ul>
            {list.map(a => (
              <li key={a.id} className="flex flex-wrap items-start gap-3 border-b border-line/60 px-4 py-3 last:border-0">
                <SeverityBadge s={a.severity} />
                <div className="min-w-0 flex-1 basis-64">
                  <Link href={`/domains/${a.hostname}?alert=${a.id}`} className="text-sm font-semibold hover:text-accent">{a.hostname}</Link>
                  <span className="ml-2 rounded bg-line px-1.5 py-0.5 text-[10px] text-muted">{a.type}</span>
                  <p className="text-xs text-muted">{a.message}</p>
                  <p className="mt-0.5 text-[11px] text-muted"><Meta a={a} /></p>
                </div>
                {TASKS_ENABLED
                  ? canAct && <AlertActions id={a.id} status={a.status as 'open' | 'acked' | 'resolved'} hostname={a.hostname} />
                  : repo.tasksSupported && <Link href={`/audit/${a.hostname}`} className="rounded-lg border border-line px-2.5 py-1 text-xs hover:bg-line/50">Quét SEO</Link>}
              </li>
            ))}
          </ul>
        )}
      </Panel>
      {TASKS_ENABLED && <p className="text-xs text-muted">
        Cảnh báo tự đóng khi số liệu hồi phục. &ldquo;Việc cần làm&rdquo; dùng để theo dõi và đo xem việc sửa có tác dụng không. Hai thứ này độc lập: cảnh báo tự đóng không có nghĩa việc đã có hiệu quả.
        {!canAct && ' Chỉ Admin được xác nhận, đánh dấu đã xử lý và tạo việc.'}
      </p>}
    </>
  )
}

export default perfPage('alerts', AlertsPage)
