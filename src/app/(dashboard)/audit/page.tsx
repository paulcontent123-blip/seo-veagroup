import Link from 'next/link'
import { AuditBySite } from '@/components/AuditBySite'
import { AuditList } from '@/components/AuditList'
import { DomainSelect } from '../keywords/controls'
import { PageGuide } from '@/components/PageGuide'
import { Panel } from '@/components/ui'
import { countAudit } from '@/lib/audit/issues'
import { loadAuditItems } from '@/lib/audit/load'
import { filterAudit } from '@/lib/audit/report'
import { DEMO_SITE_LISTED } from '@/lib/features'
import { getRepo } from '@/lib/repo'
import { DEMO_SITE, loadAudit, loadLatestScans } from '@/lib/seo/store'
import { loadTrackingSummary } from '@/lib/seo/tracking-io'
import { percentFixed } from '@/lib/seo/tracking'
import { createClient } from '@/lib/supabase/server'
import { getSessionProfile } from '@/lib/users/session'
import { ScanButton } from './forms'
import { RulesTab } from './RulesTab'
import { ScanRunLine } from './ScanRunLine'
import { loadScanSchedule } from '@/lib/jobs/seo-scan'
import { buildAlertConfig, type AlertRuleRow } from '@/lib/jobs/rules-config'
import { fmtDateTime } from '@/lib/format'
import { perfPage } from '@/lib/perf'

export const maxDuration = 120   // một lượt Tự sửa trên web thật gồm vài lần quét và báo web làm mới (thay đổi 028)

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
const KINDS = [['', 'Tất cả'], ['data', 'Đọc dữ liệu'], ['seo', 'SEO Audit'], ['fix', 'Hệ thống tự sửa']] as const
const LEVELS = [['', 'Mọi mức'], ['high', 'High'], ['medium', 'Medium']] as const

/** Nhóm nút dính liền, chọn một. */
function Segments({ items }: { items: { href: string; on: boolean; label: string; cls: string }[] }) {
  return (
    <div className="inline-flex rounded-lg border border-line bg-bg p-0.5">
      {items.map(i => (
        <Link key={i.label} href={i.href} className={`tabular rounded-md px-3 py-1 font-semibold ${i.on ? 'bg-accent text-white' : `${i.cls} hover:bg-line/60`}`}>{i.label}</Link>
      ))}
    </div>
  )
}

async function AuditPage({ searchParams }: { searchParams: SP }) {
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
  const [me, domains, scans, audit, all, progress, auto] = await Promise.all([
    getSessionProfile(), repo.listDomains(), latest, scanned, loadAuditItems(repo, sb, { scanned, latest }), loadTrackingSummary(sb), loadScanSchedule(sb),
  ])
  const isAdmin = me?.role === 'admin'

  // `ai` là tên cũ của tab này, giữ để link cũ còn mở được.
  const kindParam = one(sp.kind) === 'ai' ? 'fix' : one(sp.kind)
  const kind = KINDS.find(([v]) => v === kindParam)?.[0] ?? ''
  const level = LEVELS.find(([v]) => v === one(sp.level))?.[0] ?? ''
  const site = domains.find(d => d.hostname === one(sp.site))?.hostname ?? ''
  const inKind = (k: typeof kind) => filterAudit(all, { kind: k, site })
  const list = filterAudit(all, { kind, level, site })
  const exportHref = (format: 'xlsx' | 'csv') => {
    const q = new URLSearchParams({ type: 'audit', format })
    if (kind) q.set('kind', kind)
    if (level) q.set('level', level)
    if (site) q.set('site', site)
    return `/api/export?${q}`
  }
  const names = new Map(domains.map(d => [d.hostname, d.displayName]))
  // Mặc định gộp theo web cho gọn; đã chọn một web thì liệt kê thẳng.
  const flat = one(sp.view) === 'flat'
  const href = (o: { kind?: string; level?: string; view?: string }) => {
    const q = new URLSearchParams()
    const k = o.kind ?? kind, l = o.level ?? level
    if (k) q.set('kind', k)
    if (l) q.set('level', l)
    if (site) q.set('site', site)
    const v = o.view ?? (flat ? 'flat' : '')
    if (v) q.set('view', v)
    return q.size ? `/audit?${q}` : '/audit'
  }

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
      <PageGuide here="audit" />
      <ScanRunLine schedule={auto.schedule} last={auto.last} now={new Date().getTime()} />
      {/* Một khung lọc: loại (kèm số) ở trên, web, mức và cách xem ở dưới. */}
      <div className="rounded-xl border border-line bg-card text-xs">
        <div className="flex flex-wrap gap-x-1 border-b border-line px-2">
          {KINDS.map(([v, l]) => (
            <Link key={v} href={href({ kind: v })} className={`-mb-px flex items-center gap-2 border-b-2 px-3 py-3 ${kind === v ? 'border-accent font-semibold text-accent' : 'border-transparent text-muted hover:text-fg'}`}>
              {l}<span className={`tabular rounded-full px-2 py-0.5 text-[11px] font-semibold ${kind === v ? 'bg-accent/15' : 'bg-line/70'}`}>{inKind(v).length}</span>
            </Link>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3 px-4 py-3">
          <DomainSelect param="site" value={site} empty={`Tất cả ${domains.length} web`} options={domains.map(d => ({ value: d.hostname, label: `${d.displayName} · ${d.hostname}` }))} />
          <Segments items={LEVELS.map(([v, l]) => ({
            href: href({ level: v }), on: level === v,
            label: v ? `${l} ${inKind(kind).filter(i => i.level === v).length}` : l,
            cls: v === 'high' ? 'text-bad' : v === 'medium' ? 'text-warn' : 'text-muted',
          }))} />
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {!site && (
              <Segments items={[
                { href: href({ view: '' }), on: !flat, label: 'Gộp theo web', cls: 'text-muted' },
                { href: href({ view: 'flat' }), on: flat, label: 'Từng dòng', cls: 'text-muted' },
              ]} />
            )}
            {/* Thẻ <a> thường để trình duyệt tải file, không chuyển trang. */}
            <span className="text-muted">Xuất {list.length} lỗi:</span>
            <a href={exportHref('xlsx')} className="rounded-lg border border-line px-3 py-1.5 font-semibold hover:border-accent hover:text-accent">⬇ Excel</a>
            <a href={exportHref('csv')} className="rounded-lg border border-line px-3 py-1.5 font-semibold hover:border-accent hover:text-accent">⬇ CSV</a>
          </div>
        </div>
      </div>

      {kind === 'fix' && <p className="rounded-lg border border-accent/30 bg-accent/10 px-4 py-2 text-xs text-accent">Các lỗi hệ thống sửa được từ dashboard, trên những web đã cài gói nhận sửa đổi. Bấm &ldquo;Sửa ở trang của web&rdquo; để sửa.</p>}
      <Panel>
        {site || flat
          ? <AuditList items={list} names={site ? undefined : names} empty="Không có lỗi nào khớp bộ lọc." />
          : <AuditBySite items={list} names={names} />}
      </Panel>

      {kind === 'seo' && (
      <>
      <p className="text-xs text-muted">Quét HTML thật của các website (tối đa 20 trang mỗi web). Cột High, Medium đếm theo loại lỗi, không theo số trang.</p>
      <Panel>
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-line text-left text-[11px] uppercase tracking-wide text-muted">
                <th className="px-4">Website</th><th className="px-3 text-right">Trang</th>
                <th className="px-3 text-right">High</th><th className="px-3 text-right">Medium</th>
                {progress && <th className="px-3 text-right" title="Lỗi đã sửa / (đã sửa + còn mở), từ lần quét đầu được theo dõi">Đã sửa</th>}
                <th className="px-3">Lần quét</th>
                {isAdmin && <th className="px-4" />}
              </tr>
            </thead>
            <tbody className="tabular">
              {rows.map(r => (
                <tr key={r.site} className="border-b border-line/60 last:border-0">
                  <td className="px-4">
                    <Link href={`/audit/${r.site}`} className="font-medium hover:text-accent">{r.name}</Link>
                    {r.site !== DEMO_SITE && <div className="text-[11px] text-muted">{r.site}</div>}
                  </td>
                  <td className="px-3 text-right">{r.pages || '–'}</td>
                  <td className="px-3 text-right font-semibold text-bad">{r.pages ? r.counts.high : '–'}</td>
                  <td className="px-3 text-right text-warn">{r.pages ? r.counts.medium : '–'}</td>
                  {progress && (() => {
                    const p = progress.get(r.site)
                    const pct = p ? percentFixed(p.fixed, p.open) : null
                    return <td className="px-3 text-right text-xs">{p && pct !== null ? <span title={`${p.open} còn mở${p.reopened ? `, ${p.reopened} quay lại` : ''}`}>{p.fixed}/{p.fixed + p.open} <span className="text-ok">{pct}%</span></span> : <span className="text-muted">–</span>}</td>
                  })()}
                  <td className="px-3 text-xs">
                    {!r.scan ? <span className="text-muted">chưa quét</span>
                      : r.scan.status === 'failed' ? <span className="text-bad" title={r.scan.error ?? ''}>lỗi: {r.scan.error?.replace('Không truy cập được trang chủ: ', 'không truy cập được, ').slice(0, 60)}</span>
                        : <span className="text-muted">{fmtDateTime(r.scan.startedAt)}</span>}
                  </td>
                  {isAdmin && <td className="px-4"><div className="flex justify-end"><ScanButton site={r.site} /></div></td>}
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

export default perfPage('audit', AuditPage)
