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
  /** Dòng đo thô, hoặc số đã gộp theo domain (database gộp sẵn). */
  uptime: UptimeCheck[] | Map<string, UptimeStats>
  dataEnd: string
  params?: AlertParams
}

const fmt = (n: number) => Math.round(n).toLocaleString('vi-VN')

/** GSC: kỳ gần nhất và kỳ liền trước cùng độ dài. */
function twoPeriods(rows: GscDay[], dataEnd: string, days: number) {
  const curFrom = addDays(dataEnd, -(days - 1))
  const prevTo = addDays(curFrom, -1)
  const cur = summarize(inRange(rows, curFrom, dataEnd))
  const prev = summarize(inRange(rows, addDays(prevTo, -(days - 1)), prevTo))
  return { cur, prev, curFrom, full: cur.days === days && prev.days === days }
}

/** Những gì luật uptime cần biết về một domain trong khoảng xét. */
export interface UptimeStats {
  /** Số lần đo thành công có thời gian phản hồi, và trung bình của chúng. */
  okCount: number
  okAvgMs: number | null
  hasOk: boolean
  /** Các lần đo cuối, cũ trước mới sau (đủ cho luật "sập N lần liên tiếp"). */
  tail: UptimeCheck[]
}

export function uptimeStats(checks: UptimeCheck[], tail: number): UptimeStats {
  const sorted = [...checks].sort((a, b) => a.checkedAt.localeCompare(b.checkedAt))
  const timed = sorted.filter(c => c.ok && c.responseMs != null)
  return {
    okCount: timed.length,
    okAvgMs: timed.length ? timed.reduce((s, c) => s + (c.responseMs as number), 0) / timed.length : null,
    hasOk: sorted.some(c => c.ok),
    tail: sorted.slice(-Math.max(1, tail)),
  }
}

const statsFor = (uptime: EvalInput['uptime'], hostname: string, tail: number): UptimeStats | null => {
  if (!Array.isArray(uptime)) return uptime.get(hostname) ?? null
  const mine = uptime.filter(u => u.hostname === hostname)
  return mine.length ? uptimeStats(mine, tail) : null
}

/**
 * Có đủ số liệu mới để kết luận một cảnh báo ĐÃ HẾT hay không. Không có số liệu không có nghĩa là đã ổn:
 * khi trả false, cảnh báo đang mở được giữ nguyên dù luật không còn sinh ra nó.
 */
export function canClear({ gsc, uptime, dataEnd, params = DEFAULT_ALERT_PARAMS }: Omit<EvalInput, 'hostnames'>) {
  return (hostname: string, type: string): boolean => {
    const periods = (days: number) => twoPeriods(gsc.filter(r => r.hostname === hostname), dataEnd, days)
    switch (type) {
      case 'click_drop': return periods(params.click_drop.window_days).full
      case 'position_drop': {
        const w = params.position_drop.window_days
        const p = periods(w)
        return w === params.click_drop.window_days && p.full
          && Math.min(p.cur.impressions, p.prev.impressions) >= params.position_drop.min_impressions
      }
      // Web sập chỉ hết khi lần đo mới nhất truy cập được (sập nhiều ngày liền vẫn là sập).
      case 'site_down': return statsFor(uptime, hostname, params.site_down.consecutive)?.tail.at(-1)?.ok === true
      case 'slow_response': return (statsFor(uptime, hostname, params.site_down.consecutive)?.okCount ?? 0) >= Math.max(1, params.slow_response.min_checks)
      default: return true
    }
  }
}

export function evaluateAlerts({ hostnames, gsc, uptime, dataEnd, params = DEFAULT_ALERT_PARAMS }: EvalInput): AlertDraft[] {
  const out: AlertDraft[] = []

  for (const hostname of hostnames) {
    const rows = gsc.filter(r => r.hostname === hostname)

    // ── GSC: so kỳ gần nhất với kỳ liền trước cùng độ dài
    const w = params.click_drop.window_days
    const { cur, prev, curFrom, full } = twoPeriods(rows, dataEnd, w)

    if (full) {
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
    const stats = statsFor(uptime, hostname, params.site_down.consecutive)
    if (!stats) continue

    const n = params.site_down.consecutive
    const lastN = stats.tail.slice(-n)
    if (stats.hasOk && lastN.length === n && lastN.every(c => !c.ok)) {
      out.push({
        hostname, type: 'site_down', severity: 'critical',
        message: `Site không phản hồi hợp lệ ${n} lần kiểm tra liên tiếp (mã ${lastN[lastN.length - 1].statusCode ?? 'timeout'})`,
        metrics: { consecutive: n },
      })
    }
    // Cần tối thiểu `min_checks` lần đo thành công: một lần chậm thoáng qua (hoặc do mạng nơi đo) không đủ để báo.
    if (stats.okAvgMs !== null && stats.okCount >= Math.max(1, params.slow_response.min_checks)) {
      const avg = stats.okAvgMs
      if (avg > params.slow_response.threshold_ms) {
        out.push({
          hostname, type: 'slow_response',
          severity: avg > params.slow_response.high_ms ? 'high' : 'medium',
          message: `Thời gian phản hồi trung bình ${Math.round(avg)} ms (${stats.okCount} lần đo), vượt ngưỡng ${params.slow_response.threshold_ms} ms`,
          metrics: { avgMs: avg, checks: stats.okCount },
        })
      }
    }
  }

  const rank = { critical: 0, high: 1, medium: 2 } as const
  return out.sort((a, b) => rank[a.severity] - rank[b.severity])
}
