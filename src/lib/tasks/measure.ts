import { daysBetween } from '../dates'
import { inRange, pctChange, summarize } from '../aggregate'
import { addDays } from '../dates'
import type { GscDay, PeriodSummary } from '../types'

/** Hằng số đo (spec 004 mục 4.5). */
export const FINAL_DAYS = 28        // cửa sổ kết luận
export const INTERIM_DAYS = 7       // từ mốc này có số liệu tạm
export const NEUTRAL_PCT = 10       // |thay đổi clicks| trong ngưỡng này = không đổi rõ rệt
export const MIN_IMPRESSIONS = 500  // ở cửa sổ 28 ngày; cửa sổ ngắn hơn tỉ lệ theo số ngày

export type Verdict = 'better' | 'neutral' | 'worse'

export interface Metrics {
  before: PeriodSummary
  after: PeriodSummary
  clicksPct: number | null
  impressionsPct: number | null
  ctrPct: number | null
  positionDelta: number           // dương = vị trí xấu đi (số lớn hơn)
}

export type Measurement =
  | { kind: 'pending'; daysUntilInterim: number }
  | { kind: 'interim'; windowDays: number; daysUntilFinal: number; verdict: Verdict; metrics: Metrics }
  | { kind: 'final'; windowDays: number; verdict: Verdict; metrics: Metrics }
  | { kind: 'insufficient'; windowDays: number; reason: string; metrics: Metrics | null }

type Row = Pick<GscDay, 'date' | 'clicks' | 'impressions' | 'position'>

/**
 * So sánh cấp domain trước/sau ngày sửa `doneOn` (không tính ngày sửa).
 * Cửa sổ = số ngày đã có dữ liệu sau ngày sửa (tối đa 28), cửa sổ "trước" cùng độ dài.
 * Chỉ là so sánh trước/sau, không chứng minh nhân quả.
 */
export function measureImpact(rows: Row[], doneOn: string, dataEnd: string): Measurement {
  const available = Math.max(0, daysBetween(doneOn, dataEnd))
  if (available < INTERIM_DAYS) return { kind: 'pending', daysUntilInterim: INTERIM_DAYS - available }

  const w = Math.min(available, FINAL_DAYS)
  const before = summarize(inRange(rows, addDays(doneOn, -w), addDays(doneOn, -1)))
  const after = summarize(inRange(rows, addDays(doneOn, 1), addDays(doneOn, w)))
  const metrics: Metrics = {
    before, after,
    clicksPct: pctChange(after.clicks, before.clicks),
    impressionsPct: pctChange(after.impressions, before.impressions),
    ctrPct: pctChange(after.ctr, before.ctr),
    positionDelta: after.position - before.position,
  }

  if (before.days < w || after.days < w) {
    return { kind: 'insufficient', windowDays: w, reason: `Thiếu dữ liệu: có ${before.days}/${w} ngày trước và ${after.days}/${w} ngày sau`, metrics }
  }
  const minImpr = Math.round((MIN_IMPRESSIONS * w) / FINAL_DAYS)
  if (before.impressions < minImpr || after.impressions < minImpr) {
    return { kind: 'insufficient', windowDays: w, reason: `Lượng hiển thị quá thấp để kết luận (cần từ ${minImpr} lượt hiển thị mỗi bên)`, metrics }
  }
  if (metrics.clicksPct === null) {
    return { kind: 'insufficient', windowDays: w, reason: 'Kỳ trước không có clicks để so sánh', metrics }
  }
  const verdict: Verdict = metrics.clicksPct > NEUTRAL_PCT ? 'better' : metrics.clicksPct < -NEUTRAL_PCT ? 'worse' : 'neutral'
  return available >= FINAL_DAYS
    ? { kind: 'final', windowDays: w, verdict, metrics }
    : { kind: 'interim', windowDays: w, daysUntilFinal: FINAL_DAYS - available, verdict, metrics }
}

export const VERDICT_LABEL: Record<Verdict, string> = {
  better: 'Tốt lên', neutral: 'Không đổi rõ rệt', worse: 'Xấu đi',
}
