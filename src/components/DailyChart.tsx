'use client'
import { Area, AreaChart, CartesianGrid, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

export interface Band { from: string; to: string; label: string }

/** Clicks theo ngày; tô vùng kỳ cảnh báo (đậm) và kỳ liền trước (nhạt) khi có. */
export function DailyChart({ data, alert, prev, height = 220, label = 'Clicks' }: {
  data: { date: string; clicks: number }[]; alert?: Band; prev?: Band; height?: number; label?: string
}) {
  const fmt = (n: number) => (n >= 1e3 ? (n / 1e3).toFixed(n >= 1e4 ? 0 : 1) + 'K' : String(n))
  const short = (d: string) => d.slice(8) + '/' + d.slice(5, 7)
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--line)" />
          <XAxis dataKey="date" tickFormatter={short} minTickGap={28} tick={{ fill: 'var(--muted)', fontSize: 11 }} axisLine={false} tickLine={false} />
          <YAxis tick={{ fill: 'var(--muted)', fontSize: 11 }} axisLine={false} tickLine={false} width={44} tickFormatter={fmt} />
          {prev && <ReferenceArea x1={prev.from} x2={prev.to} fill="var(--accent)" fillOpacity={0.08} label={{ value: prev.label, fill: 'var(--muted)', fontSize: 10, position: 'insideTopLeft' }} />}
          {alert && <ReferenceArea x1={alert.from} x2={alert.to} fill="var(--bad)" fillOpacity={0.18} label={{ value: alert.label, fill: 'var(--bad)', fontSize: 10, position: 'insideTopLeft' }} />}
          <Tooltip
            contentStyle={{ background: 'var(--card)', border: '1px solid var(--line)', borderRadius: 8, color: 'var(--fg)', fontSize: 12 }}
            labelFormatter={l => String(l).split('-').reverse().join('/')}
            formatter={v => [Number(v).toLocaleString('vi-VN'), label]}
          />
          <Area type="monotone" dataKey="clicks" stroke="var(--accent)" fill="var(--accent)" fillOpacity={0.15} strokeWidth={2} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}
