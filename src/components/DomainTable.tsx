import Link from 'next/link'
import { fmtDelta, fmtNum, fmtPct, fmtPos } from '@/lib/format'
import type { DomainRow } from '@/lib/views'
import { DeployBadge } from './ui'

export function DomainTable({ rows, showGroup = true }: { rows: DomainRow[]; showGroup?: boolean }) {
  if (!rows.length) return <p className="p-6 text-center text-sm text-muted">Không có domain phù hợp.</p>
  return (
    <div className="overflow-x-auto">
      <table className="tabular w-full text-[13px]">
        <thead>
          <tr className="border-b border-line text-left text-[11px] uppercase tracking-wide text-muted">
            <th className="px-4 py-2 font-semibold">Domain</th>
            {showGroup && <th className="px-3 py-2 font-semibold">Nhóm</th>}
            <th className="px-3 py-2 text-right font-semibold">Clicks</th>
            <th className="px-3 py-2 text-right font-semibold">Δ</th>
            <th className="px-3 py-2 text-right font-semibold">Impr.</th>
            <th className="px-3 py-2 text-right font-semibold">CTR</th>
            <th className="px-3 py-2 text-right font-semibold">Vị trí</th>
            <th className="px-4 py-2 font-semibold">Trạng thái</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.domain.hostname} className="border-b border-line/60 last:border-0 hover:bg-line/30">
              <td className="px-4 py-2">
                <Link href={`/domains/${r.domain.hostname}`} className="text-[13px] font-semibold hover:text-accent">{r.domain.displayName}</Link>
                <div className="mt-px text-[11px] text-faint">{r.domain.hostname}{r.unreachable && <span className="ml-2 text-bad">không truy cập được</span>}</div>
              </td>
              {showGroup && <td className="px-3 py-2 text-muted">{r.domain.groupName}</td>}
              <td className="px-3 py-2 text-right">{r.hasData ? fmtNum(r.cur.clicks) : '–'}</td>
              <td className={`px-3 py-2 text-right ${r.clicksDelta == null ? 'text-muted' : r.clicksDelta >= 0 ? 'text-ok' : 'text-bad'}`}>{r.hasData ? fmtDelta(r.clicksDelta) : '–'}</td>
              <td className="px-3 py-2 text-right">{r.hasData ? fmtNum(r.cur.impressions) : '–'}</td>
              <td className="px-3 py-2 text-right">{r.hasData ? fmtPct(r.cur.ctr) : '–'}</td>
              <td className="px-3 py-2 text-right">{r.hasData ? fmtPos(r.cur.position) : '–'}</td>
              <td className="px-4 py-2"><DeployBadge on={r.deployed} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
