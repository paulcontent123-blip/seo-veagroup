import { COVERAGE_DAYS, type Ga4Coverage, type GscCoverage } from '@/lib/google/coverage'
import type { CheckResult } from './actions'

const nf = (n: number) => n.toLocaleString('vi-VN')

function gscText(g: GscCoverage): { text: string; cls: string } {
  if (g.status === 'ok') return { text: `Có số (${g.days}/${COVERAGE_DAYS} ngày)`, cls: 'text-ok' }
  if (g.status === 'empty') return { text: `Đọc được, ${COVERAGE_DAYS} ngày chưa có lượt nào`, cls: 'text-warn' }
  if (g.status === 'no_access') return { text: 'Chưa cấp quyền', cls: 'text-bad' }
  return { text: `Lỗi: ${g.detail}`, cls: 'text-bad' }
}

function ga4Text(g: Ga4Coverage): { text: string; cls: string } {
  if (g.status === 'ok') return { text: `Có số (${nf(g.sessions)} sessions)`, cls: 'text-ok' }
  if (g.status === 'unmapped') return { text: 'Chưa gán property', cls: 'text-bad' }
  if (g.status === 'error') return { text: `Lỗi: ${g.detail}`, cls: 'text-bad' }
  return g.hosts.length
    ? { text: `Property không có sessions cho tên miền này, đang ghi nhận: ${g.hosts.join(', ')}`, cls: 'text-warn' }
    : { text: `Property ${COVERAGE_DAYS} ngày không có lượt nào (kiểm tra mã đo trên web)`, cls: 'text-warn' }
}

export function CoverageTable({ rows }: { rows: NonNullable<CheckResult['coverage']> }) {
  const full = rows.filter(r => r.gsc.status === 'ok' && r.ga4.status === 'ok').length
  return (
    <div>
      <p className="mb-1.5 text-muted">{full}/{rows.length} domain có đủ số Search Console và GA4 trong {COVERAGE_DAYS} ngày gần nhất.</p>
      <div className="max-h-96 overflow-auto">
        <table className="w-full min-w-[480px] text-left">
          <thead>
            <tr className="border-b border-line text-[10px] uppercase tracking-wide text-muted">
              <th className="py-1 pr-3">Domain</th><th className="py-1 pr-3">Search Console</th><th className="py-1">GA4</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(r => {
              const gsc = gscText(r.gsc), ga4 = ga4Text(r.ga4)
              return (
                <tr key={r.hostname} className="border-b border-line/60 align-top last:border-0">
                  <td className="py-1.5 pr-3"><div className="font-semibold">{r.hostname}</div><div className="text-[10px] text-faint">{r.group}</div></td>
                  <td className={`py-1.5 pr-3 ${gsc.cls}`}>{gsc.text}</td>
                  <td className={`break-words py-1.5 ${ga4.cls}`}>{ga4.text}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
