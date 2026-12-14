// Bảng domain theo bố cục demo gốc: Domain, Status, Group, Sessions, Clicks (GSC), CTR, Avg Pos.
import Link from 'next/link'
import { Fragment } from 'react'
import { countAudit, type AuditItem } from '@/lib/audit/issues'
import { fmtNum, fmtPct, fmtPos } from '@/lib/format'
import { CONNECTIONS, connectionOf, sortByConnection, type Connection, type DomainRow } from '@/lib/views'

const STATUS_CLS: Record<Connection, string> = { connected: 'bg-ok/10 text-ok', gsc: 'bg-warn/10 text-warn', ga4: 'bg-accent/10 text-accent', none: 'bg-line/60 text-faint' }
const LABEL = Object.fromEntries(CONNECTIONS) as Record<Connection, string>

function Status({ r }: { r: DomainRow }) {
  const c = connectionOf(r)
  return <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${STATUS_CLS[c]}`}>{LABEL[c]}</span>
}

function Counts({ hostname, issues }: { hostname: string; issues: AuditItem[] }) {
  const c = countAudit(issues.filter(i => i.hostname === hostname))
  const cell = (n: number, cls: string) => (n ? <Link href={`/audit?site=${hostname}`} className={`font-semibold ${cls}`}>{n}</Link> : <span className="text-faint">0</span>)
  return <><td className="px-3 text-right font-mono">{cell(c.high, 'text-bad')}</td><td className="px-4 text-right font-mono">{cell(c.medium, 'text-warn')}</td></>
}

const noGsc = <span className="text-faint">Chưa kết nối GSC</span>

/** `grouped`: xếp theo trạng thái kết nối, mỗi nhóm có một dòng tiêu đề kèm số lượng. */
export function DomainTable({ rows, grouped = false, issues }: {
  rows: DomainRow[]; grouped?: boolean
  /** Lỗi từ trung tâm Audit; có thì thêm hai cột đếm High, Medium. */
  issues?: AuditItem[]
}) {
  if (!rows.length) return <p className="p-6 text-center text-sm text-muted">Không có domain phù hợp.</p>
  return (
    <div className="overflow-x-auto">
      <table className="w-full">
        <thead>
          <tr className="border-b border-line text-left">
            <th className="px-4">Domain</th>
            <th className="px-3">Status</th>
            <th className="px-3">Group</th>
            <th className="px-3">Sessions</th>
            <th className="px-3">Người dùng</th>
            <th className="px-3">Clicks (GSC)</th>
            <th className="px-3">Impr.</th>
            <th className="px-3">CTR</th>
            <th className="px-4">Avg Pos</th>
            {issues && <><th className="px-3 text-right" title="Lỗi High trong Audit">High</th><th className="px-4 text-right" title="Lỗi Medium trong Audit">Medium</th></>}
          </tr>
        </thead>
        <tbody>
          {(grouped ? sortByConnection(rows) : rows).map((r, i, list) => (
            <Fragment key={r.domain.hostname}>
            {grouped && (i === 0 || connectionOf(list[i - 1]) !== connectionOf(r)) && (
              <tr className="border-b border-line bg-line/40">
                <th colSpan={issues ? 11 : 9} scope="colgroup" className="px-4 py-2 text-left text-[11px] font-bold uppercase tracking-wide text-muted">
                  {LABEL[connectionOf(r)]} ({list.filter(x => connectionOf(x) === connectionOf(r)).length})
                </th>
              </tr>
            )}
            <tr className="border-b border-line/60 last:border-0 hover:bg-line/30">
              <td className="px-4">
                <Link href={`/domains/${r.domain.hostname}`} className="text-[13px] font-semibold hover:text-accent">{r.domain.displayName}</Link>
                <div className="mt-px text-[11px] text-faint">
                  {r.domain.hostname}{r.unreachable && <span className="ml-2 text-bad">không truy cập được</span>}
                </div>
              </td>
              <td className="px-3"><Status r={r} /></td>
              <td className="px-3">{r.domain.groupName}</td>
              <td className="px-3 font-mono">{r.sessions !== null ? fmtNum(r.sessions) : !r.hasData && <span className="font-sans">{noGsc}</span>}{r.sessions === null && r.hasData && '–'}</td>
              <td className="px-3 font-mono">{r.users !== null && fmtNum(r.users)}</td>
              <td className="px-3 font-mono">{r.hasData ? fmtNum(r.cur.clicks) : r.sessions !== null && <span className="font-sans">{noGsc}</span>}</td>
              <td className="px-3 font-mono">{r.hasData && fmtNum(r.cur.impressions)}</td>
              <td className="px-3 font-mono">{r.hasData && fmtPct(r.cur.ctr, 2)}</td>
              <td className="px-4 font-mono">{r.hasData && fmtPos(r.cur.position)}</td>
              {issues && <Counts hostname={r.domain.hostname} issues={issues} />}
            </tr>
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  )
}
