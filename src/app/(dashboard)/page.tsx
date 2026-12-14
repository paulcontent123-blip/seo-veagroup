import { AutoPrint } from '@/components/AutoPrint'
import Link from 'next/link'
import { BarChart } from '@/components/BarChart'
import { DomainTable } from '@/components/DomainTable'
import { Kpi, Panel, PeriodPicker, SeverityBadge } from '@/components/ui'
import { inRange, pctChange, previousPeriod, sumByDate, sumByMonth } from '@/lib/aggregate'
import { fmtNum, fmtPct, fmtPos } from '@/lib/format'
import { parsePeriod } from '@/lib/period'
import { getRepo } from '@/lib/repo'
import { loadDomainRows } from '@/lib/views'

type SP = Promise<Record<string, string | string[] | undefined>>

export default async function OverviewPage({ searchParams }: { searchParams: SP }) {
  const repo = await getRepo()
  const period = parsePeriod(await searchParams, repo.dataEnd())
  // Biểu đồ 6 tháng gần nhất: từ ngày 1 của tháng cách đây 5 tháng
  const end = repo.dataEnd()
  const d = new Date(end + 'T00:00:00Z')
  const chartFrom = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 5, 1)).toISOString().slice(0, 10)
  // Một khoảng phủ cả biểu đồ, kỳ đang chọn và kỳ liền trước: GSC và GA4 mỗi thứ chỉ đọc một lần.
  const prevPeriod = previousPeriod(period.from, period.to)
  const span = { from: prevPeriod.from < chartFrom ? prevPeriod.from : chartFrom, to: period.to > end ? period.to : end }
  const [rows, alerts, gsc, ga4] = await Promise.all([
    loadDomainRows(repo, period, span),
    repo.alerts(),
    repo.gscDaily(span.from, span.to),
    repo.ga4Daily(span.from, span.to),
  ])

  // Tổng toàn hệ thống: cộng clicks/impr. Vị trí = trung bình có trọng số theo impr.
  const withData = rows.filter(r => r.hasData)
  const sum = (k: 'cur' | 'prev') => {
    const clicks = withData.reduce((s, r) => s + r[k].clicks, 0)
    const impressions = withData.reduce((s, r) => s + r[k].impressions, 0)
    const pos = impressions ? withData.reduce((s, r) => s + r[k].position * r[k].impressions, 0) / impressions : 0
    return { clicks, impressions, ctr: impressions ? clicks / impressions : 0, position: pos }
  }
  const cur = sum('cur'), prev = sum('prev')

  const monthly = sumByMonth(sumByDate(inRange(gsc, chartFrom, end)))

  // Traffic (sessions GA4): biểu đồ 6 tháng và so với kỳ liền trước.
  const totalSessions = (from: string, to: string) => inRange(ga4, from, to).reduce((n, r) => n + r.sessions, 0)
  const sessions = totalSessions(period.from, period.to)
  const prevSessions = totalSessions(prevPeriod.from, prevPeriod.to)
  const byMonth = new Map<string, number>()
  for (const r of inRange(ga4, chartFrom, end)) byMonth.set(r.date.slice(0, 7), (byMonth.get(r.date.slice(0, 7)) ?? 0) + r.sessions)
  const traffic = [...byMonth].sort(([a], [b]) => a.localeCompare(b))
    .map(([m, value]) => ({ label: `T${Number(m.slice(5))}/${m.slice(2, 4)}`, sessions: value }))

  const top = [...rows].filter(r => r.hasData).sort((a, b) => b.cur.clicks - a.cur.clicks).slice(0, 8)
  const deployed = rows.filter(r => r.deployed).length

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <AutoPrint />
      <h1 className="sr-only">Overview</h1>
        <PeriodPicker base="/" range={period.range} from={period.from} to={period.to} />
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Sessions (GA4)" value={fmtNum(sessions)} delta={pctChange(sessions, prevSessions)} />
        <Kpi label="Clicks" value={fmtNum(cur.clicks)} delta={pctChange(cur.clicks, prev.clicks)} />
        <Kpi label="Impressions" value={fmtNum(cur.impressions)} delta={pctChange(cur.impressions, prev.impressions)} />
        <Kpi label="CTR" value={fmtPct(cur.ctr)} delta={pctChange(cur.ctr, prev.ctr)} />
        <Kpi label="Vị trí TB" value={fmtPos(cur.position)} delta={pctChange(cur.position, prev.position)} invert />
        <Kpi label="Domain deployed" value={`${deployed}/${rows.length}`} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Traffic theo tháng" sub="Sessions GA4 · 6 tháng gần nhất">
          <div className="p-4">
            {traffic.length ? <BarChart data={traffic} xKey="label" yKey="sessions" color="var(--warn)" />
              : <p className="py-16 text-center text-sm text-muted">Chưa có dữ liệu GA4.</p>}
          </div>
        </Panel>
        <Panel title="GSC Clicks theo tháng" sub="Toàn hệ thống · 6 tháng gần nhất">
          <div className="p-4"><BarChart data={monthly} xKey="label" yKey="clicks" /></div>
        </Panel>
        <Panel title="Impressions theo tháng" sub="Toàn hệ thống · 6 tháng gần nhất">
          <div className="p-4"><BarChart data={monthly} xKey="label" yKey="impressions" color="var(--ok)" /></div>
        </Panel>
      </div>

      <Panel title="Top domain theo clicks" action={<Link href="/domains" className="text-xs text-accent hover:underline">Xem tất cả →</Link>}>
        <DomainTable rows={top} />
      </Panel>

      <Panel title="Cảnh báo gần đây" action={<Link href="/alerts" className="text-xs text-accent hover:underline">Xem tất cả →</Link>}>
        {alerts.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted">Không có cảnh báo nào đang mở.</p>
        ) : (
          <ul>
            {alerts.slice(0, 3).map(a => (
              <li key={a.id} className="flex items-start gap-3 border-b border-line/60 px-4 py-3 last:border-0">
                <SeverityBadge s={a.severity} />
                <div className="min-w-0">
                  <Link href={`/domains/${a.hostname}`} className="text-sm font-semibold hover:text-accent">{a.hostname}</Link>
                  <p className="text-xs text-muted">{a.message}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  )
}
