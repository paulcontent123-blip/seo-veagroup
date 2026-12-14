import Link from 'next/link'
import { Panel } from '@/components/ui'
import { DEMO_SITE_LISTED } from '@/lib/features'
import { getRepo } from '@/lib/repo'
import { countBySeverity, findIssues } from '@/lib/seo/rules'
import { DEMO_SITE, loadAudit, loadLatestScans } from '@/lib/seo/store'
import { createClient } from '@/lib/supabase/server'
import { getSessionProfile } from '@/lib/users/session'
import { ScanButton } from './forms'
import { RulesTab } from './RulesTab'
import { buildAlertConfig, type AlertRuleRow } from '@/lib/jobs/rules-config'
import { fmtDateTime } from '@/lib/format'

export const maxDuration = 60

function Tabs({ active }: { active: 'results' | 'rules' }) {
  return (
    <div className="flex flex-wrap gap-2 border-b border-line text-sm">
      {([['results', '/audit', 'Kết quả quét'], ['rules', '/audit?tab=rules', 'Bộ quy tắc']] as const).map(([v, href, l]) => (
        <Link key={v} href={href} className={`-mb-px border-b-2 px-3 py-2 ${active === v ? 'border-accent font-semibold text-accent' : 'border-transparent text-muted hover:text-fg'}`}>{l}</Link>
      ))}
    </div>
  )
}

export default async function AuditPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tab = (await searchParams).tab === 'rules' ? 'rules' : 'results'
  const repo = await getRepo()
  if (!repo.tasksSupported) {
    return <p className="rounded-xl border border-dashed border-line p-8 text-center text-sm text-muted">SEO Audit lưu kết quả trong Supabase nên cần kết nối Supabase.</p>
  }
  const sb = await createClient()
  if (tab === 'rules') {
    const [me, rules] = await Promise.all([getSessionProfile(), sb.from('alert_rules').select('type, params, enabled')])
    if (rules.error) throw new Error(rules.error.message)
    const { params, disabled } = buildAlertConfig((rules.data ?? []) as AlertRuleRow[])
    return (
      <>
        <h1 className="sr-only">SEO Audit · Bộ quy tắc</h1>
        <Tabs active="rules" />
        <RulesTab params={params} disabled={disabled} isAdmin={me?.role === 'admin'} />
      </>
    )
  }
  const [me, domains, scans, audit] = await Promise.all([getSessionProfile(), repo.listDomains(), loadLatestScans(sb), loadAudit(sb, undefined, { text: false })])
  const isAdmin = me?.role === 'admin'

  const sites = [
    ...(DEMO_SITE_LISTED ? [{ site: DEMO_SITE, name: 'Site mẫu (thử Áp dụng / Hoàn tác)' }] : []),
    ...domains.map(d => ({ site: d.hostname, name: d.displayName })),
  ]
  const rows = sites.map(s => {
    const own = audit.rows.filter(p => p.site === s.site).map(p => p.page)
    return { ...s, scan: scans.get(s.site), pages: own.length, counts: countBySeverity(findIssues(own, audit.siteChecks.get(s.site))) }
  }).sort((a, b) =>
    Number(b.site === DEMO_SITE) - Number(a.site === DEMO_SITE) || b.counts.high - a.counts.high || b.pages - a.pages || a.site.localeCompare(b.site))

  const total = rows.filter(r => r.site !== DEMO_SITE).reduce(
    (s, r) => ({ pages: s.pages + r.pages, high: s.high + r.counts.high, medium: s.medium + r.counts.medium, low: s.low + r.counts.low }),
    { pages: 0, high: 0, medium: 0, low: 0 })

  return (
    <>
      <Tabs active="results" />
      <div>
        <h1 className="sr-only">SEO Audit</h1>
        <p className="text-xs text-muted">Quét HTML thật của các website (tối đa 20 trang mỗi web) và chỉ ra lỗi on-page. Phần này là dữ liệu thật, không phải mô phỏng.</p>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {([['Trang đã quét', total.pages, ''], ['Lỗi mức cao', total.high, 'text-bad'], ['Mức vừa', total.medium, 'text-warn'], ['Mức thấp', total.low, 'text-muted']] as const).map(([l, v, c]) => (
          <div key={l} className="rounded-xl border border-line bg-card p-4">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-muted">{l}</div>
            <div className={`tabular mt-1 text-2xl font-bold ${c}`}>{v}</div>
          </div>
        ))}
      </div>
      <Panel>
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-line text-left text-[11px] uppercase tracking-wide text-muted">
                <th className="px-4 py-2 font-semibold">Website</th><th className="px-3 py-2 text-right font-semibold">Trang</th>
                <th className="px-3 py-2 text-right font-semibold">Cao</th><th className="px-3 py-2 text-right font-semibold">Vừa</th>
                <th className="px-3 py-2 text-right font-semibold">Thấp</th><th className="px-3 py-2 font-semibold">Lần quét</th>
                {isAdmin && <th className="px-4 py-2" />}
              </tr>
            </thead>
            <tbody className="tabular">
              {rows.map(r => (
                <tr key={r.site} className="border-b border-line/60 last:border-0">
                  <td className="px-4 py-2">
                    <Link href={`/audit/${r.site}`} className="font-medium hover:text-accent">{r.name}</Link>
                    {r.site !== DEMO_SITE && <div className="text-[11px] text-muted">{r.site}</div>}
                  </td>
                  <td className="px-3 py-2 text-right">{r.pages || '–'}</td>
                  <td className="px-3 py-2 text-right font-semibold text-bad">{r.pages ? r.counts.high : '–'}</td>
                  <td className="px-3 py-2 text-right text-warn">{r.pages ? r.counts.medium : '–'}</td>
                  <td className="px-3 py-2 text-right text-muted">{r.pages ? r.counts.low : '–'}</td>
                  <td className="px-3 py-2 text-xs">
                    {!r.scan ? <span className="text-muted">chưa quét</span>
                      : r.scan.status === 'failed' ? <span className="text-bad" title={r.scan.error ?? ''}>lỗi: {r.scan.error?.replace('Không truy cập được trang chủ: ', 'không truy cập được, ').slice(0, 60)}</span>
                        : <span className="text-muted">{fmtDateTime(r.scan.startedAt)}</span>}
                  </td>
                  {isAdmin && <td className="px-4 py-2"><div className="flex justify-end"><ScanButton site={r.site} /></div></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  )
}
