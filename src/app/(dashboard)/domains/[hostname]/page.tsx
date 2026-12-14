import Link from 'next/link'
import { notFound } from 'next/navigation'
import { BarChart } from '@/components/BarChart'
import { DailyChart } from '@/components/DailyChart'
import { DueLabel, MeasurementView, TaskStatusBadge } from '@/components/tasks'
import { DeployBadge, InsightPanel, Kpi, Panel, PeriodPicker, SeverityBadge } from '@/components/ui'
import { addDays } from '@/lib/dates'
import { keywordDiff } from '@/lib/tasks/keyword-diff'
import { loadMeasurements } from '@/lib/tasks/load'
import { getSessionProfile } from '@/lib/users/session'
import { aggregateQueries, inRange, pctChange, previousPeriod, sumByDate, sumByMonth, summarize } from '@/lib/aggregate'
import { fmtDate, fmtDuration, fmtNum, fmtPct, fmtPos, fmtDateTime } from '@/lib/format'
import { parsePeriod } from '@/lib/period'
import { TASKS_ENABLED } from '@/lib/features'
import { getRepo } from '@/lib/repo'
import { buildInsight } from '@/lib/rules/insight'
import { loadServiceAccount } from '@/lib/google/store'
import { enrichInsight } from '@/lib/seo/insight'
import { loadAudit } from '@/lib/seo/store'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient, supabaseConfigured } from '@/lib/supabase/server'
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

  const sp = await searchParams
  const alertParam = Array.isArray(sp.alert) ? sp.alert[0] : sp.alert
  const [alertCtx, me] = await Promise.all([
    alertParam ? repo.alertById(alertParam) : null,
    repo.tasksSupported ? getSessionProfile() : null,
  ])
  const ctx = alertCtx && alertCtx.hostname === hostname ? alertCtx : null
  const kwEnd = ctx?.periodEnd && ctx.periodEnd < end ? ctx.periodEnd : end
  const isAdmin = me?.role === 'admin' && me.status === 'active'

  const queriesP = repo.gscQueries(hostname, period.from, period.to)
  // Bảng tăng/giảm từ khóa cần 14 ngày tới kwEnd: thường nằm sẵn trong kỳ đang xem, khi đó không đọc lại.
  const kwFrom = addDays(kwEnd, -13)
  const kwRowsP = kwFrom >= period.from && kwEnd <= period.to
    ? queriesP.then(rows => rows.filter(r => r.date >= kwFrom && r.date <= kwEnd))
    : repo.gscQueries(hostname, kwFrom, kwEnd)

  const [gsc, queries, ga4, uptime, alerts, kwRows, tasks, source, audit] = await Promise.all([
    repo.gscDaily(prevP.from < chartFrom ? prevP.from : chartFrom, end, hostname),
    queriesP,
    repo.ga4Daily(prevP.from, period.to, hostname),
    repo.recentUptime(hostname, 10),
    repo.alerts().then(a => a.filter(x => x.hostname === hostname)),
    kwRowsP,
    TASKS_ENABLED ? repo.tasks({ hostname }) : Promise.resolve([]),
    repo.sourceKind(),
    supabaseConfigured() ? createClient().then(sb => loadAudit(sb, hostname)) : null,
  ])
  const measurements = await loadMeasurements(repo, tasks)
  const kwMoves = keywordDiff(kwRows, kwEnd)
  const today = new Date().toISOString().slice(0, 10)
  const sourceMock = source === 'mock'
  const daily = sumByDate(inRange(gsc, addDays(end, -89), end)).map(r => ({ date: r.date, clicks: r.clicks }))
  const band = ctx?.periodStart && ctx.periodEnd ? { from: ctx.periodStart, to: ctx.periodEnd, label: 'Kỳ cảnh báo' } : undefined
  const prevBand = band ? (() => { const len = Math.round((Date.parse(band.to) - Date.parse(band.from)) / 86400000) + 1; return { from: addDays(band.from, -len), to: addDays(band.from, -1), label: 'Kỳ trước' } })() : undefined

  const cur = summarize(inRange(gsc, period.from, period.to))
  const prev = summarize(inRange(gsc, prevP.from, prevP.to))
  const hasData = cur.days > 0
  const topQueries = aggregateQueries(queries, 20)
  const monthly = sumByMonth(sumByDate(inRange(gsc, chartFrom, end)))
  const actions = buildSeoActions(hostname, cur)
  const baseInsight = buildInsight({ hostname, name: domain.displayName, groupSlug: domain.groupSlug, cur, prev, queries: aggregateQueries(queries, 200), alerts })
  // Nhận xét kèm kết quả quét trang thật. Email service account chỉ đọc cho Admin khi domain chưa có số.
  const insight = audit
    ? enrichInsight(baseInsight, {
        hasData,
        pages: audit.rows.map(r => r.page),
        site: audit.siteChecks.get(hostname),
        serviceEmail: isAdmin && !hasData ? await loadServiceAccount(createAdminClient()).then(a => a?.client_email ?? null).catch(() => null) : null,
      })
    : baseInsight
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
        {repo.tasksSupported && <Link href={`/audit/${hostname}`} className="rounded-lg border border-line px-3 py-1.5 text-xs hover:bg-line/50">Quét SEO domain này</Link>}
        <PeriodPicker base={`/domains/${hostname}`} range={period.range} from={period.from} to={period.to} />
      </div>

      {lastCheck && !lastCheck.ok && (
        <p className="rounded-xl border border-bad/30 bg-bad/10 px-4 py-3 text-sm text-bad">
          Website không truy cập được ở lần kiểm tra gần nhất ({fmtDateTime(lastCheck.checkedAt)}{lastCheck.statusCode ? `, mã ${lastCheck.statusCode}` : ''}).
          Số liệu mô phỏng của web này được ẩn để không gây hiểu nhầm.
        </p>
      )}

      {ctx && (
        <div className="rounded-xl border border-bad/30 bg-bad/10 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <SeverityBadge s={ctx.severity} />
            <b>Cảnh báo {ctx.type}</b>
            {ctx.periodStart && ctx.periodEnd && <span className="text-muted">· {fmtDate(ctx.periodStart)} đến {fmtDate(ctx.periodEnd)}</span>}
            <span className="text-muted">· {ctx.status === 'open' ? 'đang mở' : ctx.status === 'acked' ? 'đã xác nhận' : 'đã đóng'}</span>
            <Link href="/alerts" className="ml-auto text-xs text-muted hover:text-fg">← Về danh sách cảnh báo</Link>
          </div>
          <p className="mt-1 text-xs text-muted">{ctx.message}</p>
        </div>
      )}

      {hasData && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi label="Clicks" value={fmtNum(cur.clicks)} delta={pctChange(cur.clicks, prev.clicks)} />
            <Kpi label="Impressions" value={fmtNum(cur.impressions)} delta={pctChange(cur.impressions, prev.impressions)} />
            <Kpi label="CTR" value={fmtPct(cur.ctr)} delta={pctChange(cur.ctr, prev.ctr)} />
            <Kpi label="Vị trí TB" value={fmtPos(cur.position)} delta={pctChange(cur.position, prev.position)} invert />
          </div>


          <Panel title="Clicks theo ngày" sub={band ? 'Vùng đỏ là kỳ cảnh báo, vùng xanh nhạt là kỳ liền trước' : '90 ngày gần nhất'}>
            <div className="p-4"><DailyChart data={daily} alert={band} prev={prevBand} /></div>
          </Panel>

          <div className="grid gap-4 lg:grid-cols-2">
            <Panel title="Clicks theo tháng" sub="6 tháng gần nhất"><div className="p-4"><BarChart data={monthly} xKey="label" yKey="clicks" /></div></Panel>
            <Panel title="Impressions theo tháng" sub="6 tháng gần nhất"><div className="p-4"><BarChart data={monthly} xKey="label" yKey="impressions" color="var(--ok)" /></div></Panel>
          </div>
        </>
      )}

      {ga.sessions > 0 && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi label="Sessions (GA4)" value={fmtNum(ga.sessions)} delta={pctChange(ga.sessions, gaPrev.sessions)} />
          <Kpi label="Người dùng (GA4)" value={fmtNum(ga.users)} delta={pctChange(ga.users, gaPrev.users)} />
          <Kpi label="Engagement rate" value={fmtPct(ga.engaged / ga.sessions)} />
          <Kpi label="Thời gian TB / session" value={fmtDuration(ga.dur / ga.sessions)} />
        </div>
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

      {hasData && (
        <Panel title="Từ khóa thay đổi mạnh nhất" sub={`7 ngày kết thúc ${fmtDate(kwEnd)} so với 7 ngày trước đó. Gợi ý để điều tra, không phải kết luận nguyên nhân.`}>
          <div className="grid gap-0 md:grid-cols-2 md:divide-x md:divide-line">
            {([['Rơi mạnh nhất', kwMoves.losers, 'text-bad'], ['Tăng mạnh nhất', kwMoves.gainers, 'text-ok']] as const).map(([title, list, cls]) => (
              <div key={title} className="p-4">
                <h3 className={`mb-2 text-xs font-bold uppercase tracking-wide ${cls}`}>{title === 'Rơi mạnh nhất' ? '↓' : '↑'} {title}</h3>
                {list.length === 0 ? <p className="text-xs text-muted">Không có thay đổi đáng kể.</p> : (
                  <ul className="space-y-1.5">
                    {list.map(m => (
                      <li key={m.query} className="flex items-baseline gap-2 text-[13px]">
                        <span className="min-w-0 flex-1 truncate" title={m.query}>{m.query}</span>
                        <span className="tabular text-xs text-muted">{fmtNum(m.prevClicks)} → {fmtNum(m.clicks)}</span>
                        <span className={`tabular w-14 text-right text-xs font-semibold ${cls}`}>{m.clicksDelta > 0 ? '+' : ''}{fmtNum(m.clicksDelta)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </Panel>
      )}

      <div className={`grid gap-4 ${TASKS_ENABLED ? 'lg:grid-cols-2' : ''}`}>
        <Panel title="Lịch sử uptime" sub="Các lần kiểm tra gần nhất">
          {uptime.length === 0 ? <p className="p-4 text-sm text-muted">Chưa có lần kiểm tra nào.</p> : (
            <table className="tabular w-full text-[13px]">
              <tbody>
                {[...uptime].reverse().map((u, i) => (
                  <tr key={i} className="border-b border-line/60 last:border-0">
                    <td className="px-4 py-1.5 text-xs text-muted">{fmtDateTime(u.checkedAt)}</td>
                    <td className={`px-3 py-1.5 font-semibold ${u.ok ? 'text-ok' : 'text-bad'}`}>{u.ok ? 'Sống' : 'Lỗi'}{u.statusCode ? ` · ${u.statusCode}` : ''}</td>
                    <td className="px-4 py-1.5 text-right text-xs text-muted">{u.responseMs != null ? `${fmtNum(u.responseMs)} ms` : '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>

        {TASKS_ENABLED && <Panel title="Việc của domain này" action={isAdmin ? <Link href={`/tasks?new=1&host=${encodeURIComponent(hostname)}`} className="rounded-lg border border-line px-2.5 py-1 text-xs hover:bg-line/50">+ Tạo việc</Link> : undefined}>
          {!repo.tasksSupported ? <p className="p-4 text-sm text-muted">Việc cần làm cần kết nối Supabase.</p>
            : tasks.length === 0 ? <p className="p-4 text-sm text-muted">Chưa có việc nào.</p> : (
              <ul>
                {tasks.map(t => {
                  const m = measurements.get(t.id)
                  return (
                    <li key={t.id} className="space-y-2 border-b border-line/60 px-4 py-3 last:border-0">
                      <div className="flex items-start gap-2">
                        <TaskStatusBadge s={t.status} />
                        <div className="min-w-0 flex-1">
                          <Link href={`/tasks?task=${t.id}`} className="text-sm font-medium hover:text-accent">{t.title}</Link>
                          <p className="text-[11px] text-muted">{t.assigneeEmail ?? 'Chưa giao'} · hạn <DueLabel status={t.status} dueDate={t.dueDate} today={today} /></p>
                        </div>
                      </div>
                      {m && t.doneOn && <MeasurementView m={m} mock={sourceMock} doneOn={t.doneOn} dataEnd={end} />}
                    </li>
                  )
                })}
              </ul>
            )}
        </Panel>}
      </div>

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
