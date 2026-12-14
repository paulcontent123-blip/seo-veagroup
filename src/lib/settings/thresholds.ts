import { z } from 'zod'

const num = (label: string, min: number, max: number) =>
  z.coerce.number({ error: `${label}: phải là số` }).min(min, `${label}: tối thiểu ${min}`).max(max, `${label}: tối đa ${max}`)
const int = (label: string, min: number, max: number) => num(label, min, max).int(`${label}: phải là số nguyên`)

export const thresholdSchema = z.object({
  clickHigh: num('Click drop', 1, 99),
  clickCritical: num('Ngưỡng gửi email khi giảm clicks', 1, 100),
  minClicks: int('Số clicks tối thiểu', 0, 100000),
  positionDiff: num('Position drop', 0.1, 50),
  minImpressions: int('Lượt hiển thị tối thiểu', 0, 10000000),
  slowMs: int('Response time', 50, 60000),
  slowHighMs: int('Response time mức High', 50, 60000),
  minChecks: int('Số lần đo tối thiểu', 1, 50),
  consecutive: int('Số lần lỗi liên tiếp', 1, 20),
})
  .refine(v => v.clickCritical > v.clickHigh, { message: 'Ngưỡng gửi email phải lớn hơn mức báo của Click drop' })
  .refine(v => v.slowHighMs >= v.slowMs, { message: 'Mức High của Response time không được nhỏ hơn ngưỡng báo' })

export type Thresholds = z.infer<typeof thresholdSchema>

/** Dạng lưu trong `alert_rules.params`, giữ nguyên các khóa khác đã có. */
export function toRuleParams(v: Thresholds): Record<string, Record<string, number>> {
  return {
    click_drop: { high_pct: v.clickHigh, critical_pct: v.clickCritical, min_clicks: v.minClicks },
    position_drop: { min_diff: v.positionDiff, min_impressions: v.minImpressions },
    slow_response: { threshold_ms: v.slowMs, high_ms: v.slowHighMs, min_checks: v.minChecks },
    site_down: { consecutive: v.consecutive },
  }
}
