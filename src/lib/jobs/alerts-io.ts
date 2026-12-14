import type { SupabaseClient } from '@supabase/supabase-js'
import { canClear, evaluateAlerts, type AlertParams, type UptimeStats } from '../rules/alerts'
import { reconcileAlerts, type ActiveAlert } from './reconcile-alerts'
import { buildAlertConfig, ALERT_TYPES, type AlertRuleRow } from './rules-config'
import type { GscDay } from '../types'

export interface AlertCounts {
  opened: number; updated: number; resolved: number
  /** Cảnh báo Critical vừa mở, dùng để gửi email. */
  newCritical: { hostname: string; message: string }[]
}
export interface DomainRef { id: string; hostname: string }

export async function loadAlertConfig(sb: SupabaseClient) {
  const { data, error } = await sb.from('alert_rules').select('type, params, enabled')
  if (error) throw new Error(`alert_rules: ${error.message}`)
  return buildAlertConfig((data ?? []) as AlertRuleRow[])
}

/**
 * Tính cảnh báo từ dữ liệu đã có trong DB rồi đối chiếu với cảnh báo đang mở.
 * `scope` giới hạn loại được phép tạo/cập nhật/đóng (route uptime chỉ đụng site_down, slow_response).
 */
export async function applyAlerts(
  sb: SupabaseClient, domains: DomainRef[], dataEnd: string,
  gsc: GscDay[], uptime: Map<string, UptimeStats>, params: AlertParams, disabled: Set<string>, scope: ReadonlySet<string>,
): Promise<AlertCounts> {
  const hostnames = domains.map(d => d.hostname)
  const idOf = new Map(domains.map(d => [d.hostname, d.id]))
  const hostOf = new Map(domains.map(d => [d.id, d.hostname]))

  // Loại bị tắt: không sinh mới, và cảnh báo đang mở của loại đó sẽ bị resolve (vì không còn draft).
  const drafts = evaluateAlerts({ hostnames, gsc, uptime, dataEnd, params }).filter(d => !disabled.has(d.type))

  const { data, error } = await sb.from('alerts')
    .select('id, domain_id, type, status, severity, message, period_start, period_end, metrics')
    .in('status', ['open', 'acked'])
  if (error) throw new Error(`alerts: ${error.message}`)
  const active: ActiveAlert[] = (data ?? []).flatMap(r => {
    const hostname = hostOf.get(r.domain_id as string)
    return hostname ? [{
      id: r.id as string, hostname, type: r.type as string, status: r.status as 'open' | 'acked',
      severity: r.severity as string, message: r.message as string,
      periodStart: (r.period_start as string | null) ?? null, periodEnd: (r.period_end as string | null) ?? null,
      metrics: r.metrics,
    }] : []
  })

  // Loại bị tắt thì đóng luôn; loại đang bật chỉ đóng khi số liệu mới cho thấy đã hết.
  const cleared = canClear({ gsc, uptime, dataEnd, params })
  const { toInsert, toUpdate, toResolve } = reconcileAlerts(drafts, active, scope, a => disabled.has(a.type) || cleared(a.hostname, a.type))

  if (toInsert.length) {
    const { error } = await sb.from('alerts').insert(toInsert.map(d => ({
      domain_id: idOf.get(d.hostname), type: d.type, severity: d.severity, message: d.message,
      metrics: d.metrics, period_start: d.periodStart ?? null, period_end: d.periodEnd ?? null, status: 'open',
    })))
    if (error) throw new Error(`alerts insert: ${error.message}`)
  }
  for (const { id, draft } of toUpdate) {
    const { error } = await sb.from('alerts').update({
      severity: draft.severity, message: draft.message, metrics: draft.metrics,
      period_start: draft.periodStart ?? null, period_end: draft.periodEnd ?? null,
    }).eq('id', id)
    if (error) throw new Error(`alerts update: ${error.message}`)
  }
  if (toResolve.length) {
    const { error } = await sb.from('alerts').update({ status: 'resolved', resolved_at: new Date().toISOString(), resolved_by: null }).in('id', toResolve)
    if (error) throw new Error(`alerts resolve: ${error.message}`)
  }
  return {
    opened: toInsert.length, updated: toUpdate.length, resolved: toResolve.length,
    newCritical: toInsert.filter(d => d.severity === 'critical').map(d => ({ hostname: d.hostname, message: d.message })),
  }
}

export const SYNC_ALERT_SCOPE: ReadonlySet<string> = new Set(ALERT_TYPES)
export const UPTIME_ALERT_SCOPE: ReadonlySet<string> = new Set(['site_down', 'slow_response'])
