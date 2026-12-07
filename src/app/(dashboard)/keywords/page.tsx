import Link from 'next/link'
import { Panel } from '@/components/ui'
import { addDays } from '@/lib/dates'
import { fmtNum } from '@/lib/format'
import { parsePeriod } from '@/lib/period'
import { TASKS_ENABLED } from '@/lib/features'
import { getRepo } from '@/lib/repo'
import { buildSeoActions } from '@/lib/rules/seo-actions'
import { keywordDiff, type KeywordMove } from '@/lib/tasks/keyword-diff'
import { getSessionProfile } from '@/lib/users/session'
import { loadDomainRows } from '@/lib/views'

type SP = Promise<Record<string, string | string[] | undefined>>
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? ''
type Move = KeywordMove & { hostname: string }

export default async function KeywordsPage({ searchParams }: { searchParams: SP }) {
  const repo = await getRepo()
  const end = repo.dataEnd()
  const filter = one((await searchParams).domain)
  const me = repo.tasksSupported ? await getSessionProfile() : null
  const canCreate = TASKS_ENABLED && me?.role === 'admin' && me.status === 'active'

  const period = parsePeriod({}, end)
  const [rows, uptime] = await Promise.all([loadDomainRows(repo, period), repo.uptime(undefined, 30)])
  const withData = rows.filter(r => r.hasData && (!filter || r.domain.hostname === filter))

  const actions = withData
    .flatMap(r => buildSeoActions(r.domain.hostname, r.cur).map(a => ({ ...a, name: r.domain.displayName })))
    .sort((a, b) => (a.priority === b.priority ? 0 : a.priority === 'high' ? -1 : 1))

  // Từ khóa rơi/tăng: 7 ngày gần nhất so với 7 ngày trước, gộp mọi domain đang xem.
  const diffs = await Promise.all(withData.map(async r => {
    const q = await repo.gscQueries(r.domain.hostname, addDays(end, -13), end)
    const d = keywordDiff(q, end, 7, 5)
    const tag = (m: KeywordMove): Move => ({ ...m, hostname: r.domain.hostname })
    return { losers: d.losers.map(tag), gainers: d.gainers.map(tag) }
  }))
  const losers = diffs.flatMap(d => d.losers).sort((a, b) => a.clicksDelta - b.clicksDelta).slice(0, 8)
  const gainers = diffs.flatMap(d => d.gainers).sort((a, b) => b.clicksDelta - a.clicksDelta).slice(0, 8)

  const lastCheck = new Map(uptime.map(u => [u.hostname, u] as const))   // danh sách đã sắp theo thời gian: dòng cuối thắng

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold">Keywords &amp; Uptime</h1>
        <form className="flex items-center gap-2 text-xs">
          <select name="domain" defaultValue={filter} className="rounded-lg border border-line bg-bg2 px-2 py-1.5">
            <option value="">Tất cả domain có dữ liệu</option>
            {rows.filter(r => r.hasData).map(r => <option key={r.domain.hostname} value={r.domain.hostname}>{r.domain.displayName}</option>)}
          </select>
          <button className="rounded-lg border border-line px-3 py-1.5 hover:bg-line/50">Lọc</button>
        </form>
      </div>

      <Panel title="Gợi ý hành động SEO" sub={`Tính từ số liệu 28 ngày gần nhất của từng domain.${TASKS_ENABLED ? ' Bấm Tạo việc để giao cho một người.' : ''}`}>
        {actions.length === 0 ? <p className="p-6 text-center text-sm text-muted">Không có gợi ý nào cho các domain đang xem.</p> : (
          <ul>
            {actions.slice(0, 40).map((a, i) => (
              <li key={i} className="flex flex-wrap items-start gap-3 border-b border-line/60 px-4 py-3 last:border-0">
                <span className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${a.priority === 'high' ? 'bg-bad/15 text-bad' : 'bg-warn/15 text-warn'}`}>{a.priority === 'high' ? 'Cao' : 'Vừa'}</span>
                <div className="min-w-0 flex-1 basis-64">
                  <Link href={`/domains/${a.hostname}`} className="text-sm font-semibold hover:text-accent">{a.name}</Link>
                  <p className="text-xs text-muted">{a.task}</p>
                </div>
                {canCreate && (
                  <Link href={`/tasks?new=1&host=${encodeURIComponent(a.hostname)}&action=${a.key}`} className="rounded-lg border border-line px-2.5 py-1 text-xs hover:bg-line/50">Tạo việc</Link>
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        {([['↓ Từ khóa rơi mạnh nhất', losers, 'text-bad'], ['↑ Từ khóa tăng mạnh nhất', gainers, 'text-ok']] as const).map(([title, list, cls]) => (
          <Panel key={title} title={title} sub="7 ngày gần nhất so với 7 ngày trước đó (theo clicks)">
            {list.length === 0 ? <p className="p-4 text-sm text-muted">Không có thay đổi đáng kể.</p> : (
              <ul>
                {list.map(m => (
                  <li key={m.hostname + m.query} className="flex items-baseline gap-2 border-b border-line/60 px-4 py-2 text-[13px] last:border-0">
                    <div className="min-w-0 flex-1">
                      <div className="truncate" title={m.query}>{m.query}</div>
                      <Link href={`/domains/${m.hostname}`} className="text-[11px] text-muted hover:text-accent">{m.hostname}</Link>
                    </div>
                    <span className="tabular text-xs text-muted">{fmtNum(m.prevClicks)} → {fmtNum(m.clicks)}</span>
                    <span className={`tabular w-14 text-right text-xs font-semibold ${cls}`}>{m.clicksDelta > 0 ? '+' : ''}{fmtNum(m.clicksDelta)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        ))}
      </div>

      <Panel title="Uptime" sub="Lần kiểm tra gần nhất của từng domain">
        <div className="grid gap-2 p-4 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map(r => {
            const u = lastCheck.get(r.domain.hostname)
            return (
              <Link key={r.domain.hostname} href={`/domains/${r.domain.hostname}`} className="flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-xs hover:bg-line/40">
                <span className={`h-2 w-2 shrink-0 rounded-full ${!u ? 'bg-line' : u.ok ? 'bg-ok' : 'bg-bad'}`} />
                <span className="min-w-0 flex-1 truncate">{r.domain.hostname}</span>
                <span className="tabular text-muted">{!u ? 'chưa đo' : u.ok ? `${fmtNum(u.responseMs ?? 0)} ms` : u.statusCode ?? 'lỗi'}</span>
              </Link>
            )
          })}
        </div>
      </Panel>
    </>
  )
}
