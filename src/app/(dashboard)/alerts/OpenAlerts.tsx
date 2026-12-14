// Trang Alerts: chỉ các cảnh báo đang mở, cùng dòng (đã khử trùng) với trang Audit.
import Link from 'next/link'
import { AuditList } from '@/components/AuditList'
import { PageGuide } from '@/components/PageGuide'
import { Panel } from '@/components/ui'
import { countAudit } from '@/lib/audit/issues'
import { loadAuditItems } from '@/lib/audit/load'
import { getRepo } from '@/lib/repo'
import { createClient, supabaseConfigured } from '@/lib/supabase/server'

export async function OpenAlerts() {
  const repo = await getRepo()
  const [all, domains] = await Promise.all([
    loadAuditItems(repo, supabaseConfigured() ? await createClient() : null),
    repo.listDomains(),
  ])
  const items = all.filter(i => i.fromAlert)
  const c = countAudit(items)

  return (
    <>
      <h1 className="sr-only">Alerts</h1>
      <PageGuide here="alerts" />
      {items.length > 0 && (
        <p role="status" className="rounded-xl border border-bad/30 bg-bad/10 px-4 py-3 text-sm">
          <b className="text-bad">{items.length} cảnh báo cần giải quyết</b>
          <span className="text-muted"> · {c.high} High, {c.medium} Medium</span>
        </p>
      )}
      <Panel><AuditList items={items} names={new Map(domains.map(d => [d.hostname, d.displayName]))} empty="Không có cảnh báo nào cần giải quyết." /></Panel>
      <p className="text-xs text-muted">
        <Link href="/audit?tab=rules#canh-bao" className="text-accent hover:underline">Xem quy tắc cảnh báo ⓘ</Link>
      </p>
    </>
  )
}
