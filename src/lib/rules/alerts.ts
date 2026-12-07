// Luật sinh cảnh báo — hàm thuần, dễ test (ROADMAP 2.3). Ngưỡng lấy từ `alert_rules`.
import { addDays } from '../dates'
import { inRange, pctChange, summarize } from '../aggregate'
import type { GscDay, Severity, UptimeCheck } from '../types'

export interface AlertParams {
  /** `min_clicks`: kỳ trước phải có ít nhất chừng này clicks; số quá nhỏ (2 → 0) không phải là sụt giảm đáng báo. */
  click_drop: { window_days: number; high_pct: number; critical_pct: number; min_clicks: number }
  /** `min_impressions`: mỗi kỳ phải đủ lượt hiển thị thì vị trí trung bình mới có ý nghĩa. */
  position_drop: { window_days: number; min_diff: number; min_impressions: number }
  slow_response: { threshold_ms: number; high_ms: number; min_checks: number }
  site_down: { consecutive: number }
}

export const DEFAULT_ALERT_PARAMS: AlertParams = {
  click_drop: { window_days: 7, high_pct: 20, critical_pct: 30, min_clicks: 20 },
  position_drop: { window_days: 7, min_diff: 1.5, min_impressions: 100 },
  slow_response: { threshold_ms: 500, high_ms: 1000, min_checks: 3 },
  site_down: { consecutive: 3 },
}

export interface AlertDraft {
  hostname: string
  type: keyof AlertParams
  severity: Severity
  message: string
  periodStart?: string
  periodEnd?: string
  metrics: Record<string, number>
}

export interface EvalInput {
  hostnames: string[]
  gsc: GscDay[]
  uptime: UptimeCheck[]
  dataEnd: string
  params?: AlertParams
}

const fmt = (n: number) => Math.round(n).toLocaleString('vi-VN')

export function evaluateAlerts({ hostnames, gsc, uptime, dataEnd, params = DEFAULT_ALERT_PARAMS }: EvalInput): AlertDraft[] {
  const out: AlertDraft[] = []

  for (const hostname of hostnames) {
    const rows = gsc.filter(r => r.hostname === hostname)

    // ── GSC: so kỳ gần nhất với kỳ liền trước cùng độ dài
    const w = params.click_drop.window_days
    const curFrom = addDays(dataEnd, -(w - 1))
    const prevTo = addDays(curFrom, -1)
    const prevFrom = addDays(prevTo, -(w - 1))
    const cur = summarize(inRange(rows, curFrom, dataEnd))
    const prev = summarize(inRange(rows, prevFrom, prevTo))

    if (cur.days === w && prev.days === w) {
      const change = pctChange(cur.clicks, prev.clicks)
      if (change !== null && prev.clicks >= params.click_drop.min_clicks && -change > params.click_drop.high_pct) {
        const drop = -change
        out.push({
          hostname, type: 'click_drop',
          severity: drop > params.click_drop.critical_pct ? 'critical' : 'high',
          message: `Clicks giảm ${drop.toFixed(1)}% so với ${w} ngày trước (${fmt(prev.clicks)} → ${fmt(cur.clicks)})`,
          periodStart: curFrom, periodEnd: dataEnd,
          metrics: { clicks: cur.clicks, prevClicks: prev.clicks, dropPct: drop },
        })
      }
      const wp = params.position_drop.window_days
      if (wp === w) {
        const diff = cur.position - prev.position
        const enough = Math.min(cur.impressions, prev.impressions) >= params.position_drop.min_impressions
        if (enough && diff > params.position_drop.min_diff) {
          out.push({
            hostname, type: 'position_drop', severity: 'high',
            message: `Vị trí trung bình từ ${prev.position.toFixed(1)} → ${cur.position.toFixed(1)} (xấu đi ${diff.toFixed(1)} bậc)`,
            periodStart: curFrom, periodEnd: dataEnd,
            metrics: { position: cur.position, prevPosition: prev.position, diff },
          })
        }
      }
    }

    // ── Uptime
    const checks = uptime.filter(u => u.hostname === hostname).sort((a, b) => a.checkedAt.localeCompare(b.checkedAt))
    if (!checks.length) continue

    const n = params.site_down.consecutive
    const lastN = checks.slice(-n)
    const hasAnyOk = checks.some(c => c.ok)
    if (hasAnyOk && lastN.length === n && lastN.every(c => !c.ok)) {
      out.push({
        hostname, type: 'site_down', severity: 'critical',
        message: `Site không phản hồi hợp lệ ${n} lần kiểm tra liên tiếp (mã ${lastN[lastN.length - 1].statusCode ?? 'timeout'})`,
        metrics: { consecutive: n },
      })
    }
    const okChecks = checks.filter(c => c.ok && c.responseMs != null)
    // Cần tối thiểu `min_checks` lần đo thành công: một lần chậm thoáng qua (hoặc do mạng nơi đo) không đủ để báo.
    if (okChecks.length >= Math.max(1, params.slow_response.min_checks)) {
      const avg = okChecks.reduce((s, c) => s + (c.responseMs as number), 0) / okChecks.length
      if (avg > params.slow_response.threshold_ms) {
        out.push({
          hostname, type: 'slow_response',
          severity: avg > params.slow_response.high_ms ? 'high' : 'medium',
          message: `Thời gian phản hồi trung bình ${Math.round(avg)} ms (${okChecks.length} lần đo), vượt ngưỡng ${params.slow_response.threshold_ms} ms`,
          metrics: { avgMs: avg, checks: okChecks.length },
        })
      }
    }
  }

  const rank = { critical: 0, high: 1, medium: 2 } as const
  return out.sort((a, b) => rank[a.severity] - rank[b.severity])
}
