// Trang GA4 Analytics (UC-13): 7/28/90 ngày, so với kỳ liền trước, theo từng domain.
import Link from 'next/link'
import { DailyChart } from '@/components/DailyChart'
import { Kpi, Panel } from '@/components/ui'
import { inRange, pctChange, previousPeriod } from '@/lib/aggregate'
import { addDays, eachDay } from '@/lib/dates'
import { fmtDate, fmtDelta, fmtDuration, fmtNum, fmtPct } from '@/lib/format'
import { getRepo } from '@/lib/repo'
import { createClient, supabaseConfigured } from '@/lib/supabase/server'
import type { Ga4Day } from '@/lib/types'

type SP = Promise<Record<string, string | string[] | undefined>>
const RANGES = [7, 28, 90]

function total(rows: Ga4Day[]) {
  const s = rows.reduce((a, r) => ({
    sessions: a.sessions + r.sessions, users: a.users + r.totalUsers, newUsers: a.newUsers + r.newUsers,
    engaged: a.engaged + r.engagedSessions, duration: a.duration + r.avgSessionDuration * r.sessions,
  }), { sessions: 0, users: 0, newUsers: 0, engaged: 0, duration: 0 })
  return { ...s, rate: s.sessions ? s.engaged / s.sessions : 0, avg: s.sessions ? s.duration / s.sessions : 0 }
}

/** domain → Property ID (chỉ có khi chạy với Supabase). */
async function propertyMap(): Promise<Map<string, string>> {
  if (!supabaseConfigured()) return new Map()
  const sb = await createClient()
  const { data, error } = await sb.from('ga4_property_domains').select('ga4_properties(property_id), domains(hostname)')
  if (error) throw new Error(error.message)
  return new Map((data ?? []).flatMap(l => {
    const pid = (l.ga4_properties as unknown as { property_id: string } | null)?.property_id
    const host = (l.domains as unknown as { hostname: string } | null)?.hostname
    return pid && host ? [[host, pid] as const] : []
  }))
}

export default async function Ga4Page({ searchParams }: { searchParams: SP }) {
  const n = Number((await searchParams).days)
  const days = RANGES.includes(n) ? n : 28
  const repo = await getRepo()
  const end = repo.dataEnd()
  const from = addDays(end, -(days - 1))
  const prev = previousPeriod(from, end)

  const [domains, rows, mapping] = await Promise.all([repo.listDomains(), repo.ga4Daily(prev.from, end), propertyMap()])
  const cur = total(inRange(rows, from, end))
  const old = total(inRange(rows, prev.from, prev.to))

  const perDay = new Map<string, number>()
  for (const r of inRange(rows, from, end)) perDay.set(r.date, (perDay.get(r.date) ?? 0) + r.sessions)
  const daily = eachDay(from, end).map(date => ({ date, clicks: perDay.get(date) ?? 0 }))

  const list = domains
    .map(d => {
      const mine = rows.filter(r => r.hostname === d.hostname)
      const now = total(inRange(mine, from, end))
      const before = total(inRange(mine, prev.from, prev.to))
      return { domain: d, property: mapping.get(d.hostname), now, delta: pctChange(now.sessions, before.sessions), has: mine.length > 0 }
    })
    .filter(x => x.has || x.property)
    .sort((a, b) => b.now.sessions - a.now.sessions)

  return (
    <>
      <h1 className="sr-only">GA4 Analytics</h1>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-muted">Kỳ so sánh:</span>
        {RANGES.map(v => (
          <Link key={v} href={`/ga4?days=${v}`}
            className={`rounded-lg border px-3 py-1.5 ${days === v ? 'border-accent bg-accent/15 font-semibold text-accent' : 'border-line text-muted hover:text-fg'}`}>
            {v} ngày
          </Link>
        ))}
        <span className="text-faint">{fmtDate(from)} đến {fmtDate(end)}, so với {days} ngày liền trước</span>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        <Kpi label="Sessions" value={fmtNum(cur.sessions)} delta={pctChange(cur.sessions, old.sessions)} />
        <Kpi label="Người dùng" value={fmtNum(cur.users)} delta={pctChange(cur.users, old.users)} />
        <Kpi label="Người dùng mới" value={fmtNum(cur.newUsers)} delta={pctChange(cur.newUsers, old.newUsers)} />
        <Kpi label="Tỷ lệ tương tác" value={cur.sessions ? fmtPct(cur.rate) : '–'} delta={pctChange(cur.rate, old.rate)} />
        <Kpi label="Thời gian TB / session" value={cur.sessions ? fmtDuration(cur.avg) : '–'} delta={pctChange(cur.avg, old.avg)} />
      </div>

      <Panel title="Sessions theo ngày" sub="Tổng các domain có GA4">
        <div className="p-4"><DailyChart data={daily} label="Sessions" /></div>
      </Panel>

      <Panel title={`Theo domain (${list.length})`} sub="Domain đã gán property GA4 ở Settings">
        {list.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted">Chưa có dữ liệu GA4. Kết nối và gán property ở <Link href="/settings" className="text-accent">Settings</Link>.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-line text-left">
                  <th className="px-4">Domain</th><th className="px-3">Property</th>
                  <th className="px-3 text-right">Sessions</th><th className="px-3 text-right">Thay đổi</th>
                  <th className="px-3 text-right">Người dùng</th><th className="px-3 text-right">Mới</th>
                  <th className="px-3 text-right">Tương tác</th><th className="px-4 text-right">Thời gian TB</th>
                </tr>
              </thead>
              <tbody>
                {list.map(x => (
                  <tr key={x.domain.hostname} className="border-b border-line/60 last:border-0 hover:bg-line/30">
                    <td className="px-4">
                      <Link href={`/domains/${x.domain.hostname}`} className="text-[13px] font-semibold hover:text-accent">{x.domain.displayName}</Link>
                      <div className="text-[11px] text-faint">{x.domain.hostname}</div>
                    </td>
                    <td className="px-3 font-mono text-faint">{x.property ?? '–'}</td>
                    <td className="px-3 text-right">{fmtNum(x.now.sessions)}</td>
                    <td className={`px-3 text-right ${x.delta === null ? 'text-faint' : x.delta >= 0 ? 'text-ok' : 'text-bad'}`}>{fmtDelta(x.delta)}</td>
                    <td className="px-3 text-right">{fmtNum(x.now.users)}</td>
                    <td className="px-3 text-right">{fmtNum(x.now.newUsers)}</td>
                    <td className="px-3 text-right">{x.now.sessions ? fmtPct(x.now.rate) : '–'}</td>
                    <td className="px-4 text-right">{x.now.sessions ? fmtDuration(x.now.avg) : '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      <p className="text-xs text-muted">
        Người dùng được cộng theo từng ngày nên một người quay lại nhiều ngày sẽ được đếm nhiều lần; số này có thể cao hơn trong giao diện Google Analytics.
      </p>
    </>
  )
}
