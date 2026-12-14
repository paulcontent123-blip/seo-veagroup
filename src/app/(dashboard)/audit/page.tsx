import Link from 'next/link'
import { AuditList } from '@/components/AuditList'
import { Panel } from '@/components/ui'
import { countAudit } from '@/lib/audit/issues'
import { loadAuditItems } from '@/lib/audit/load'
import { DEMO_SITE_LISTED } from '@/lib/features'
import { getRepo } from '@/lib/repo'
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
      {([['results', '/audit', 'Danh sách lỗi'], ['rules', '/audit?tab=rules', 'Bộ quy tắc']] as const).map(([v, href, l]) => (
        <Link key={v} href={href} className={`-mb-px border-b-2 px-3 py-2 ${active === v ? 'border-accent font-semibold text-accent' : 'border-transparent text-muted hover:text-fg'}`}>{l}</Link>
      ))}
    </div>
  )
}

type SP = Promise<Record<string, string | string[] | undefined>>
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? ''
const KINDS = [['', 'Tất cả'], ['data', 'Đọc dữ liệu'], ['seo', 'SEO Audit'], ['ai', 'Tự sửa bằng AI']] as const
const LEVELS = [['', 'Mọi mức'], ['high', 'High'], ['medium', 'Medium']] as const

export default async function AuditPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams
  const tab = one(sp.tab) === 'rules' ? 'rules' : 'results'
  const repo = await getRepo()
  if (!repo.tasksSupported) {
    return <p className="rounded-xl border border-dashed border-line p-8 text-center text-sm text-muted">Audit lưu kết quả trong Supabase nên cần kết nối Supabase.</p>
  }
  const sb = await createClient()
  if (tab === 'rules') {
    const [me, rules] = await Promise.all([getSessionProfile(), sb.from('alert_rules').select('type, params, enabled')])
    if (rules.error) throw new Error(rules.error.message)
    const { params, disabled } = buildAlertConfig((rules.data ?? []) as AlertRuleRow[])
    return (
      <>
        <h1 className="sr-only">Audit · Bộ quy tắc</h1>
        <Tabs active="rules" />
        <RulesTab params={params} disabled={disabled} isAdmin={me?.role === 'admin'} />
      </>
    )
  }
  const scanned = loadAudit(sb, undefined, { text: false })
  const latest = loadLatestScans(sb)
  const [me, domains, scans, audit, all] = await Promise.all([
    getSessionProfile(), repo.listDomains(), latest, scanned, loadAuditItems(repo, sb, { scanned, latest }),
  ])
  const isAdmin = me?.role === 'admin'

  const kind = KINDS.find(([v]) => v === one(sp.kind))?.[0] ?? ''
  const level = LEVELS.find(([v]) => v === one(sp.level))?.[0] ?? ''
  const site = domains.find(d => d.hostname === one(sp.site))?.hostname ?? ''
  const inSite = site ? all.filter(i => i.hostname === site) : all
  const inKind = (k: string) => inSite.filter(i => !k || (k === 'ai' ? i.autoFixable : i.kind === k))
  const list = inKind(kind).filter(i => !level || i.level === level)
  const total = countAudit(inSite)
  const names = new Map(domains.map(d => [d.hostname, d.displayName]))
  const href = (o: { kind?: string; level?: string }) => {
    const q = new URLSearchParams()
    const k = o.kind ?? kind, l = o.level ?? level
    if (k) q.set('kind', k)
    if (l) q.set('level', l)
    if (site) q.set('site', site)
    return q.size ? `/audit?${q}` : '/audit'
  }
  const chip = (on: boolean) => `rounded-lg border px-3 py-1.5 ${on ? 'border-accent bg-accent/15 font-semibold text-accent' : 'border-line text-muted hover:text-fg'}`

  const sites = [
    ...(DEMO_SITE_LISTED ? [{ site: DEMO_SITE, name: 'Site mẫu (thử Áp dụng / Hoàn tác)' }] : []),
    ...domains.map(d => ({ site: d.hostname, name: d.displayName })),
  ]
  // Số High / Medium lấy từ cùng danh sách đã khử trùng nên khớp với phía trên.
  const rows = sites.map(s => ({
    ...s, scan: scans.get(s.site), pages: audit.rows.filter(p => p.site === s.site).length,
    counts: countAudit(all.filter(i => i.hostname === s.site && i.kind === 'seo')),
  })).sort((a, b) =>
    Number(b.site === DEMO_SITE) - Number(a.site === DEMO_SITE) || b.counts.high - a.counts.high || b.pages - a.pages || a.site.localeCompare(b.site))

  return (
    <>
      <h1 className="sr-only">Audit</h1>
      <Tabs active="results" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {([['High', total.high, 'text-bad'], ['Medium', total.medium, 'text-warn'], ['Đọc dữ liệu', total.data, ''], ['SEO Audit', total.seo, ''], ['Sẽ tự sửa được', total.autoFixable, 'text-accent']] as const).map(([l, v, c]) => (
          <div key={l} className="rounded-xl border border-line bg-card p-4">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-muted">{l}</div>
            <div className={`tabular mt-1 text-2xl font-bold ${c}`}>{v}</div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        {KINDS.map(([v, l]) => <Link key={v} href={href({ kind: v })} className={chip(kind === v)}>{l} ({inKind(v).length})</Link>)}
        <span className="mx-1 text-faint">|</span>
        {LEVELS.map(([v, l]) => <Link key={v} href={href({ level: v })} className={chip(level === v)}>{l}</Link>)}
        <form action="/audit" className="ml-auto flex gap-2">
          {kind && <input type="hidden" name="kind" value={kind} />}
          {level && <input type="hidden" name="level" value={level} />}
          <select name="site" defaultValue={site} aria-label="Lọc theo web" className="rounded-lg border border-line bg-bg2 px-3 py-1.5">
            <option value="">Mọi web</option>
            {domains.map(d => <option key={d.hostname} value={d.hostname}>{d.displayName} · {d.hostname}</option>)}
          </select>
          <button className="rounded-lg bg-accent px-3 py-1.5 font-semibold text-white">Lọc</button>
        </form>
      </div>

      {kind === 'ai' && <p className="rounded-lg border border-accent/30 bg-accent/10 px-4 py-2 text-xs text-accent">Hệ thống chưa tự sửa lỗi nào. Đây là các lỗi tiêu đề, mô tả đã soạn được bản nháp và sẽ tự sửa được khi có kết nối vào web.</p>}
      <p className="text-xs"><Link href="/audit?tab=rules" className="text-accent hover:underline">Xem bộ quy tắc ⓘ</Link></p>
      <Panel><AuditList items={list} names={names} empty="Không có lỗi nào khớp bộ lọc." /></Panel>

      {kind === 'seo' && (
      <>
      <p className="text-xs text-muted">Quét HTML thật của các website (tối đa 20 trang mỗi web). Cột High, Medium đếm theo loại lỗi, không theo số trang.</p>
      <Panel>
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-line text-left text-[11px] uppercase tracking-wide text-muted">
                <th className="px-4 py-2 font-semibold">Website</th><th className="px-3 py-2 text-right font-semibold">Trang</th>
                <th className="px-3 py-2 text-right font-semibold">High</th><th className="px-3 py-2 text-right font-semibold">Medium</th>
                <th className="px-3 py-2 font-semibold">Lần quét</th>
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
      )}
    </>
  )
}
