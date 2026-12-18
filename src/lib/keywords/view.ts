// Số liệu cho trang Keywords & Uptime. Chỉ tính từ dữ liệu thật đang có, không ước đoán.
import { aggregateQueries } from '../aggregate'
import { addDays } from '../dates'
import type { GscQueryRow, UptimeCheck } from '../types'

export interface RankRow {
  query: string
  position: number
  impressions: number
  /** Số bậc thay đổi so với kỳ trước (dương = tăng hạng); null nếu không đủ dữ liệu để so. */
  delta: number | null
}

/** Dưới mức này, vị trí trung bình nhảy nhiều chỉ do vài lượt tìm. */
export const MIN_IMPRESSIONS = 10
export const MIN_RANK_CHANGE = 1

/** Vị trí 7 ngày gần nhất so với 7 ngày liền trước, cho mọi từ khóa đủ lượt hiển thị. */
export function rankRows(rows: GscQueryRow[], end: string, windowDays = 7): RankRow[] {
  const from = addDays(end, -(windowDays - 1))
  const prevFrom = addDays(from, -windowDays)
  const agg = (a: string, b: string) => aggregateQueries(rows.filter(r => r.date >= a && r.date <= b), Infinity)
  const prev = new Map(agg(prevFrom, addDays(from, -1)).map(q => [q.query, q]))
  return agg(from, end).filter(q => q.impressions >= MIN_IMPRESSIONS).map(q => {
    const p = prev.get(q.query)
    return {
      query: q.query, position: q.position, impressions: q.impressions,
      delta: p && p.impressions >= MIN_IMPRESSIONS ? p.position - q.position : null,
    }
  })
}

/** Dòng database đã cộng sẵn cho một (domain, từ khóa): 7 ngày gần nhất và 7 ngày liền trước. */
export interface RankSums {
  query: string
  curClicks: number
  curImpressions: number
  curPosWeighted: number
  prevImpressions: number
  prevPosWeighted: number
}

/** Cùng kết quả với `rankRows` nhưng dựng từ số đã cộng (nhiều dòng thô → một dòng mỗi từ khóa). */
export function rankRowsFromSums(rows: RankSums[]): RankRow[] {
  return [...rows]
    .filter(r => r.curImpressions >= MIN_IMPRESSIONS)
    .sort((a, b) => b.curClicks - a.curClicks || a.query.localeCompare(b.query))
    .map(r => {
      const position = r.curPosWeighted / r.curImpressions
      return {
        query: r.query, position, impressions: r.curImpressions,
        delta: r.prevImpressions >= MIN_IMPRESSIONS ? r.prevPosWeighted / r.prevImpressions - position : null,
      }
    })
}

export function rankMoves<T extends RankRow>(rows: T[], limit = 5): { up: T[]; down: T[] } {
  const moved = rows.filter(r => r.delta !== null && Math.abs(r.delta) >= MIN_RANK_CHANGE)
  return {
    up: moved.filter(r => r.delta! > 0).sort((a, b) => b.delta! - a.delta!).slice(0, limit),
    down: moved.filter(r => r.delta! < 0).sort((a, b) => a.delta! - b.delta!).slice(0, limit),
  }
}

/** Top 10 và ngoài top 10, mỗi nhóm xếp theo lượt hiển thị. */
export function splitByPage(rows: RankRow[], limit = 5): { top: RankRow[]; beyond: RankRow[] } {
  const sorted = [...rows].sort((a, b) => b.impressions - a.impressions)
  return { top: sorted.filter(r => r.position <= 10).slice(0, limit), beyond: sorted.filter(r => r.position > 10).slice(0, limit) }
}

export const FAST_MS = 800
export const SLOW_MS = 3000
export type Speed = 'ok' | 'warn' | 'bad'
export const speedOf = (ok: boolean, ms: number | null): Speed => (!ok || (ms ?? 0) > SLOW_MS ? 'bad' : (ms ?? 0) >= FAST_MS ? 'warn' : 'ok')

export interface HourBar { speed: Speed | null; checks: number; avgMs: number | null }

/** 24 ô, mỗi ô một giờ, ô cuối là giờ gần nhất. Ô có lần đo lỗi thì tính là lỗi. */
export function hourlyBars(checks: UptimeCheck[], now: number): HourBar[] {
  const slots: UptimeCheck[][] = Array.from({ length: 24 }, () => [])
  for (const c of checks) {
    const ago = Math.floor((now - Date.parse(c.checkedAt)) / 3_600_000)
    if (ago >= 0 && ago < 24) slots[23 - ago].push(c)
  }
  return slots.map(list => {
    const times = list.filter(c => c.ok && c.responseMs !== null).map(c => c.responseMs!)
    const avgMs = times.length ? Math.round(times.reduce((a, b) => a + b, 0) / times.length) : null
    return bar(list.length, list.filter(c => !c.ok).length, avgMs)
  })
}

const bar = (checks: number, failed: number, avgMs: number | null): HourBar =>
  (checks ? { speed: speedOf(failed === 0, avgMs), checks, avgMs } : { speed: null, checks: 0, avgMs: null })

export interface HourRow { hoursAgo: number; checks: number; failed: number; avgMs: number | null }

/** 24 ô từ số database đã gộp theo giờ. */
export function barsFromHours(rows: HourRow[]): HourBar[] {
  const at = new Map(rows.map(r => [r.hoursAgo, r]))
  return Array.from({ length: 24 }, (_, i) => {
    const r = at.get(23 - i)
    return r ? bar(r.checks, r.failed, r.avgMs) : bar(0, 0, null)
  })
}
