import Link from 'next/link'
import type { Severity } from '@/lib/types'
import { fmtDelta } from '@/lib/format'

export function Panel({ title, sub, action, children }: { title?: string; sub?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-line bg-card">
      {(title || action) && (
        <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold">{title}</h2>
            {sub && <p className="text-xs text-muted">{sub}</p>}
          </div>
          {action}
        </header>
      )}
      <div>{children}</div>
    </section>
  )
}

export function Kpi({ label, value, delta, invert }: { label: string; value: string; delta?: number | null; invert?: boolean }) {
  // invert: số nhỏ hơn là tốt hơn (vị trí trung bình)
  const good = delta == null ? null : invert ? delta < 0 : delta > 0
  return (
    <div className="rounded-xl border border-line bg-card p-4">
      <div className="text-[10px] font-bold uppercase tracking-[.06em] text-faint">{label}</div>
      <div className="tabular mt-1 text-2xl font-bold">{value}</div>
      {delta !== undefined && (
        <div className={`tabular mt-0.5 text-xs ${good === null ? 'text-muted' : good ? 'text-ok' : 'text-bad'}`}>
          {fmtDelta(delta)} <span className="text-muted">so với kỳ trước</span>
        </div>
      )}
    </div>
  )
}

const SEV: Record<Severity, { label: string; cls: string }> = {
  // Giao diện chỉ có 2 mức; `critical` vẫn lưu trong database để biết lúc nào gửi email.
  critical: { label: 'High', cls: 'bg-bad/15 text-bad' },
  high: { label: 'High', cls: 'bg-bad/15 text-bad' },
  medium: { label: 'Medium', cls: 'bg-warn/15 text-warn' },
}
export const SeverityBadge = ({ s }: { s: Severity }) => (
  <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${SEV[s].cls}`}>{SEV[s].label}</span>
)

export const DeployBadge = ({ on }: { on: boolean }) => (
  <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${on ? 'bg-ok/15 text-ok' : 'bg-line text-muted'}`}>
    {on ? 'Deployed' : 'Chưa deploy'}
  </span>
)

export function SourceBanner({ kind }: { kind: 'mock' | 'live' }) {
  if (kind !== 'mock') return null
  return (
    <div role="status" className="border-b border-warn/30 bg-warn/10 px-4 py-2 text-xs text-warn">
      <b>Dữ liệu mô phỏng.</b> Đây không phải số liệu thật từ Search Console hoặc GA4. Số thật sẽ xuất hiện sau khi kết nối nguồn (giai đoạn P5).
    </div>
  )
}

export function PeriodPicker({ base, range, from, to, extra }: { base: string; range: string; from: string; to: string; extra?: Record<string, string> }) {
  const q = (o: Record<string, string>) => `${base}?${new URLSearchParams({ ...extra, ...o }).toString()}`
  const presets = [['28', '28 ngày'], ['90', '3 tháng'], ['180', '6 tháng']]
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      {presets.map(([v, l]) => (
        <Link key={v} href={q({ range: v })}
          className={`rounded-lg border px-3 py-1.5 ${range === v ? 'border-accent bg-accent/15 font-semibold text-accent' : 'border-line text-muted hover:text-fg'}`}>
          {l}
        </Link>
      ))}
      <form action={base} className="ml-1 flex items-center gap-1.5">
        {Object.entries(extra ?? {}).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        <input type="date" name="from" defaultValue={from} className="rounded-lg border border-line bg-bg2 px-2 py-1" />
        <span className="text-muted">→</span>
        <input type="date" name="to" defaultValue={to} className="rounded-lg border border-line bg-bg2 px-2 py-1" />
        <button className="rounded-lg border border-line px-3 py-1.5 hover:bg-line/50">Áp dụng</button>
      </form>
    </div>
  )
}

export function ComingSoon({ title, phase, spec }: { title: string; phase: string; spec: string }) {
  return (
    <div className="rounded-xl border border-dashed border-line p-10 text-center">
      <h1 className="text-lg font-bold">{title}</h1>
      <p className="mt-2 text-sm text-muted">Trang này thuộc giai đoạn <b>{phase}</b> trong ROADMAP ({spec} trong SPEC).</p>
    </div>
  )
}

const INSIGHT_TAG: Record<'warning' | 'opportunity' | 'tip' | 'info', { label: string; cls: string }> = {
  warning: { label: 'CẢNH BÁO', cls: 'bg-bad/15 text-bad' },
  opportunity: { label: 'CƠ HỘI', cls: 'bg-ok/15 text-ok' },
  tip: { label: 'GỢI Ý', cls: 'bg-accent/15 text-accent' },
  info: { label: 'LƯU Ý', cls: 'bg-line text-muted' },
}

export function InsightPanel({ title, insight }: { title: string; insight: import('@/lib/rules/insight').Insight }) {
  return (
    <section className="rounded-xl border border-accent/25 bg-gradient-to-br from-accent/10 to-transparent">
      <header className="flex items-center justify-between gap-3 px-4 pt-4">
        <h2 className="text-sm font-semibold">Nhận xét tự động — {title}</h2>
        <Link href="/audit?tab=rules#nhan-xet" className="rounded bg-line px-2 py-0.5 text-[10px] text-muted hover:text-accent" title="Xem các quy tắc sinh ra nhận xét này">Theo quy tắc ⓘ</Link>
      </header>
      <div className="space-y-1 px-4 pb-2 pt-2 text-sm">
        {insight.summary.map((l, i) => <p key={i}>{l}</p>)}
      </div>
      {insight.items.length > 0 && (
        <ul className="px-4 pb-3">
          {insight.items.map((it, i) => (
            <li key={i} className="flex items-start gap-3 border-t border-line/60 py-2 text-[13px]">
              <span className={`mt-0.5 shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${INSIGHT_TAG[it.kind].cls}`}>{INSIGHT_TAG[it.kind].label}</span>
              <span>{it.text}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
