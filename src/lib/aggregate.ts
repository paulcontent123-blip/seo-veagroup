import { addDays, daysBetween } from './dates'
import type { GscDay, GscQueryRow, PeriodSummary } from './types'

/** Gộp nhiều ngày. Vị trí trung bình có trọng số theo impressions (đúng cách GSC tính). */
export function summarize(rows: Pick<GscDay, 'clicks' | 'impressions' | 'position' | 'date'>[]): PeriodSummary {
  let clicks = 0, impressions = 0, posWeighted = 0
  const days = new Set<string>()
  for (const r of rows) {
    clicks += r.clicks
    impressions += r.impressions
    posWeighted += r.position * r.impressions
    days.add(r.date)
  }
  return {
    clicks, impressions,
    ctr: impressions ? clicks / impressions : 0,
    position: impressions ? posWeighted / impressions : 0,
    days: days.size,
  }
}

export const inRange = <T extends { date: string }>(rows: T[], from: string, to: string) =>
  rows.filter(r => r.date >= from && r.date <= to)

/** Kỳ liền trước có cùng độ dài. */
export function previousPeriod(from: string, to: string) {
  const len = daysBetween(from, to) + 1
  return { from: addDays(from, -len), to: addDays(from, -1) }
}

export function pctChange(cur: number, prev: number): number | null {
  if (!prev) return null
  return ((cur - prev) / prev) * 100
}

/** Cộng dồn theo ngày giữa nhiều domain. */
export function sumByDate(rows: GscDay[]): { date: string; clicks: number; impressions: number }[] {
  const m = new Map<string, { date: string; clicks: number; impressions: number }>()
  for (const r of rows) {
    const e = m.get(r.date) ?? { date: r.date, clicks: 0, impressions: 0 }
    e.clicks += r.clicks
    e.impressions += r.impressions
    m.set(r.date, e)
  }
  return [...m.values()].sort((a, b) => a.date.localeCompare(b.date))
}

/** Gộp theo tháng cho biểu đồ cột (nhãn "T10/26"). */
export function sumByMonth(daily: { date: string; clicks: number; impressions: number }[]) {
  const m = new Map<string, { month: string; clicks: number; impressions: number }>()
  for (const r of daily) {
    const key = r.date.slice(0, 7)
    const e = m.get(key) ?? { month: key, clicks: 0, impressions: 0 }
    e.clicks += r.clicks
    e.impressions += r.impressions
    m.set(key, e)
  }
  return [...m.values()]
    .sort((a, b) => a.month.localeCompare(b.month))
    .map(e => ({ ...e, label: `T${Number(e.month.slice(5))}/${e.month.slice(2, 4)}` }))
}

export interface QueryAgg {
  query: string
  clicks: number
  impressions: number
  ctr: number
  position: number
}

export function aggregateQueries(rows: GscQueryRow[], limit: number): QueryAgg[] {
  const m = new Map<string, { clicks: number; impressions: number; posW: number }>()
  for (const r of rows) {
    const e = m.get(r.query) ?? { clicks: 0, impressions: 0, posW: 0 }
    e.clicks += r.clicks
    e.impressions += r.impressions
    e.posW += r.position * r.impressions
    m.set(r.query, e)
  }
  return [...m.entries()]
    .map(([query, e]) => ({
      query, clicks: e.clicks, impressions: e.impressions,
      ctr: e.impressions ? e.clicks / e.impressions : 0,
      position: e.impressions ? e.posW / e.impressions : 0,
    }))
    .sort((a, b) => b.clicks - a.clicks)
    .slice(0, limit)
}
