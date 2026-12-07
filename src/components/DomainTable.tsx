// Bảng domain theo bố cục demo gốc: Domain, Status, Group, Sessions, Clicks (GSC), CTR, Avg Pos.
import Link from 'next/link'
import { fmtNum, fmtPct, fmtPos } from '@/lib/format'
import type { DomainRow } from '@/lib/views'

function Status({ r }: { r: DomainRow }) {
  const [text, cls] = r.hasData ? ['Đã kết nối', 'bg-ok/10 text-ok']
    : r.sessions !== null ? ['Chỉ GA4', 'bg-accent/10 text-accent']
      : ['Chưa kết nối', 'bg-line/60 text-faint']
  return <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${cls}`}>{text}</span>
}

const noGsc = <span className="text-faint">Chưa kết nối GSC</span>

export function DomainTable({ rows }: { rows: DomainRow[] }) {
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
            <th className="px-3">Clicks (GSC)</th>
            <th className="px-3">CTR</th>
            <th className="px-4">Avg Pos</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.domain.hostname} className="border-b border-line/60 last:border-0 hover:bg-line/30">
              <td className="px-4">
                <Link href={`/domains/${r.domain.hostname}`} className="text-[13px] font-semibold hover:text-accent">{r.domain.displayName}</Link>
                <div className="mt-px text-[11px] text-faint">
                  {r.domain.hostname}{r.unreachable && <span className="ml-2 text-bad">không truy cập được</span>}
                </div>
              </td>
              <td className="px-3"><Status r={r} /></td>
              <td className="px-3">{r.domain.groupName}</td>
              <td className="px-3 font-mono">{r.sessions !== null ? fmtNum(r.sessions) : !r.hasData && <span className="font-sans">{noGsc}</span>}{r.sessions === null && r.hasData && '–'}</td>
              <td className="px-3 font-mono">{r.hasData ? fmtNum(r.cur.clicks) : r.sessions !== null && <span className="font-sans">{noGsc}</span>}</td>
              <td className="px-3 font-mono">{r.hasData && fmtPct(r.cur.ctr, 2)}</td>
              <td className="px-4 font-mono">{r.hasData && fmtPos(r.cur.position)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
