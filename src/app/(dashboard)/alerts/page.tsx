import Link from 'next/link'
import { Panel, SeverityBadge } from '@/components/ui'
import { getRepo } from '@/lib/repo'
import type { Severity } from '@/lib/types'

type SP = Promise<Record<string, string | string[] | undefined>>
const FILTERS: [string, string][] = [['', 'Tất cả'], ['critical', '🔴 Critical'], ['high', '🟠 High'], ['medium', '🟡 Medium']]

export default async function AlertsPage({ searchParams }: { searchParams: SP }) {
  const sev = (await searchParams).sev
  const filter = (Array.isArray(sev) ? sev[0] : sev) ?? ''
  const all = await (await getRepo()).alerts()
  const list = filter ? all.filter(a => a.severity === (filter as Severity)) : all

  return (
    <>
      <h1 className="text-xl font-bold">Alerts</h1>
      <div className="flex flex-wrap gap-2 text-xs">
        {FILTERS.map(([v, l]) => (
          <Link key={v} href={v ? `/alerts?sev=${v}` : '/alerts'}
            className={`rounded-lg border px-3 py-1.5 ${filter === v ? 'border-accent bg-accent/15 font-semibold text-accent' : 'border-line text-muted hover:text-fg'}`}>
            {l}{v ? ` (${all.filter(a => a.severity === v).length})` : ` (${all.length})`}
          </Link>
        ))}
      </div>
      <Panel>
        {list.length === 0 ? (
          <p className="p-8 text-center text-sm text-muted">Không có cảnh báo nào.</p>
        ) : (
          <ul>
            {list.map(a => (
              <li key={a.id} className="flex items-start gap-3 border-b border-line/60 px-4 py-3 last:border-0">
                <SeverityBadge s={a.severity} />
                <div className="min-w-0 flex-1">
                  <Link href={`/domains/${a.hostname}`} className="text-sm font-semibold hover:text-accent">{a.hostname}</Link>
                  <span className="ml-2 rounded bg-line px-1.5 py-0.5 text-[10px] text-muted">{a.type}</span>
                  <p className="text-xs text-muted">{a.message}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <p className="text-xs text-muted">Việc xác nhận / đánh dấu đã xử lý (UC-09) sẽ làm ở giai đoạn P3 cùng job đồng bộ.</p>
    </>
  )
}
