import Link from 'next/link'
import { notFound } from 'next/navigation'
import { BarChart } from '@/components/BarChart'
import { DeployBadge, InsightPanel, Kpi, Panel, PeriodPicker, SeverityBadge } from '@/components/ui'
import { aggregateQueries, inRange, pctChange, previousPeriod, sumByDate, sumByMonth, summarize } from '@/lib/aggregate'
import { fmtDuration, fmtNum, fmtPct, fmtPos } from '@/lib/format'
import { parsePeriod } from '@/lib/period'
import { getRepo } from '@/lib/repo'
import { buildInsight } from '@/lib/rules/insight'
import { buildSeoActions } from '@/lib/rules/seo-actions'
import { isDeployed } from '@/lib/rules/deployed'

type SP = Promise<Record<string, string | string[] | undefined>>

export default async function DomainDetailPage({ params, searchParams }: { params: Promise<{ hostname: string }>; searchParams: SP }) {
  const { hostname: raw } = await params
  const hostname = decodeURIComponent(raw)
  const repo = await getRepo()
  const domain = (await repo.listDomains()).find(d => d.hostname === hostname)
  if (!domain) notFound()

  const period = parsePeriod(await searchParams, repo.dataEnd())
  const prevP = previousPeriod(period.from, period.to)

  const end = repo.dataEnd()
  const d = new Date(end + 'T00:00:00Z')
  const chartFrom = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 5, 1)).toISOString().slice(0, 10)

  const [gsc, queries, ga4, uptime, alerts] = await Promise.all([
    repo.gscDaily(prevP.from < chartFrom ? prevP.from : chartFrom, end, hostname),
    repo.gscQueries(hostname, period.from, period.to),
    repo.ga4Daily(prevP.from, period.to, hostname),
    repo.uptime(hostname),
    repo.alerts().then(a => a.filter(x => x.hostname === hostname)),
  ])

  const cur = summarize(inRange(gsc, period.from, period.to))
  const prev = summarize(inRange(gsc, prevP.from, prevP.to))
  const hasData = cur.days > 0
  const topQueries = aggregateQueries(queries, 20)
  const monthly = sumByMonth(sumByDate(inRange(gsc, chartFrom, end)))
  const actions = buildSeoActions(hostname, cur)
  const insight = buildInsight({ hostname, name: domain.displayName, groupSlug: domain.groupSlug, cur, prev, queries: aggregateQueries(queries, 200), alerts })
  const lastCheck = uptime.length ? uptime[uptime.length - 1] : null
  const deployed = isDeployed({ override: domain.deployedOverride, hasGscData: hasData, lastUptimeOk: lastCheck ? lastCheck.ok : null })

  const g = (rows: typeof ga4) => rows.reduce((s, r) => ({
    sessions: s.sessions + r.sessions, users: s.users + r.totalUsers, engaged: s.engaged + r.engagedSessions,
    dur: s.dur + r.avgSessionDuration * r.sessions,
  }), { sessions: 0, users: 0, engaged: 0, dur: 0 })
  const ga = g(inRange(ga4, period.from, period.to)), gaPrev = g(inRange(ga4, prevP.from, prevP.to))

  return (
    <>
      <Link href="/domains" className="text-xs text-muted hover:text-fg">← Tất cả domain</Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">{domain.displayName}</h1>
          <div className="mt-1 flex items-center gap-2 text-xs text-muted">
            <a href={`https://${hostname}`} target="_blank" rel="noopener noreferrer" className="hover:text-accent">{hostname} ↗</a>
            <span>·</span><span>{domain.groupName}</span><DeployBadge on={deployed} />
          </div>
        </div>
        <PeriodPicker base={`/domains/${hostname}`} range={period.range} from={period.from} to={period.to} />
      </div>

      {hasData && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi label="Clicks" value={fmtNum(cur.clicks)} delta={pctChange(cur.clicks, prev.clicks)} />
            <Kpi label="Impressions" value={fmtNum(cur.impressions)} delta={pctChange(cur.impressions, prev.impressions)} />
            <Kpi label="CTR" value={fmtPct(cur.ctr)} delta={pctChange(cur.ctr, prev.ctr)} />
            <Kpi label="Vị trí TB" value={fmtPos(cur.position)} delta={pctChange(cur.position, prev.position)} invert />
          </div>

          {ga.sessions > 0 && (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Kpi label="Sessions (GA4)" value={fmtNum(ga.sessions)} delta={pctChange(ga.sessions, gaPrev.sessions)} />
              <Kpi label="Người dùng (GA4)" value={fmtNum(ga.users)} delta={pctChange(ga.users, gaPrev.users)} />
              <Kpi label="Engagement rate" value={fmtPct(ga.engaged / ga.sessions)} />
              <Kpi label="Thời gian TB / session" value={fmtDuration(ga.dur / ga.sessions)} />
            </div>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            <Panel title="Clicks theo tháng" sub="6 tháng gần nhất"><div className="p-4"><BarChart data={monthly} xKey="label" yKey="clicks" /></div></Panel>
            <Panel title="Impressions theo tháng" sub="6 tháng gần nhất"><div className="p-4"><BarChart data={monthly} xKey="label" yKey="impressions" color="var(--ok)" /></div></Panel>
          </div>
        </>
      )}

      <InsightPanel title={domain.displayName} insight={insight} />

      {hasData && (
        <>
          <Panel title="Top keywords (GSC)" sub={`${topQueries.length} từ khóa nhiều clicks nhất trong kỳ`}>
            <div className="overflow-x-auto">
              <table className="tabular w-full text-[13px]">
                <thead>
                  <tr className="border-b border-line text-left text-[11px] uppercase tracking-wide text-muted">
                    <th className="px-4 py-2 font-semibold">Từ khóa</th>
                    <th className="px-3 py-2 text-right font-semibold">Clicks</th>
                    <th className="px-3 py-2 text-right font-semibold">Impr.</th>
                    <th className="px-3 py-2 text-right font-semibold">CTR</th>
                    <th className="px-4 py-2 text-right font-semibold">Vị trí</th>
                  </tr>
                </thead>
                <tbody>
                  {topQueries.map(q => (
                    <tr key={q.query} className="border-b border-line/60 last:border-0">
                      <td className="px-4 py-2">{q.query}</td>
                      <td className="px-3 py-2 text-right">{fmtNum(q.clicks)}</td>
                      <td className="px-3 py-2 text-right">{fmtNum(q.impressions)}</td>
                      <td className="px-3 py-2 text-right">{fmtPct(q.ctr)}</td>
                      <td className="px-4 py-2 text-right">{fmtPos(q.position)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Cảnh báo đang mở">
          {alerts.length === 0 ? <p className="p-4 text-sm text-muted">Không có cảnh báo.</p> : (
            <ul>{alerts.map(a => (
              <li key={a.id} className="flex items-start gap-3 border-b border-line/60 px-4 py-3 last:border-0">
                <SeverityBadge s={a.severity} /><p className="text-xs text-muted">{a.message}</p>
              </li>))}
            </ul>)}
        </Panel>
        <Panel title="Gợi ý hành động SEO">
          {actions.length === 0 ? <p className="p-4 text-sm text-muted">Chưa có gợi ý cho kỳ này.</p> : (
            <ul>{actions.map((a, i) => (
              <li key={i} className="flex items-start gap-3 border-b border-line/60 px-4 py-3 last:border-0">
                <span className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${a.priority === 'high' ? 'bg-bad/15 text-bad' : 'bg-warn/15 text-warn'}`}>{a.priority === 'high' ? 'Cao' : 'Vừa'}</span>
                <p className="text-xs text-muted">{a.task}</p>
              </li>))}
            </ul>)}
        </Panel>
      </div>
    </>
  )
}
