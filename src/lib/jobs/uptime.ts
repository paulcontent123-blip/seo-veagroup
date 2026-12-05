import type { SupabaseClient } from '@supabase/supabase-js'
import { iso, lastDataDate } from '../dates'
import type { UptimeCheck } from '../types'
import { applyAlerts, loadAlertConfig, UPTIME_ALERT_SCOPE, type AlertCounts, type DomainRef } from './alerts-io'
import { pingOne, type PingOptions } from './ping'
import { mapLimit } from './pool'

export const UPTIME_RETENTION_DAYS = 30
export const PING_CONCURRENCY = 5

export interface UptimeOutcome { checked: number; up: number; down: number; alerts: AlertCounts }

/** Ping thật các domain active, ghi uptime_checks, dọn dữ liệu cũ, cập nhật cảnh báo site_down/slow_response (UC-22). */
export async function runUptime(sb: SupabaseClient, now = new Date(), ping: PingOptions = {}): Promise<UptimeOutcome> {
  const { data: domainRows, error } = await sb.from('domains').select('id, hostname').eq('status', 'active').order('hostname')
  if (error) throw new Error(`domains: ${error.message}`)
  const domains = (domainRows ?? []) as DomainRef[]

  const results = await mapLimit(domains, PING_CONCURRENCY, async d => {
    const checkedAt = new Date().toISOString()
    return { d, checkedAt, r: await pingOne(d.hostname, ping) }
  })

  if (results.length) {
    const { error } = await sb.from('uptime_checks').insert(results.map(({ d, checkedAt, r }) => ({
      domain_id: d.id, checked_at: checkedAt, status_code: r.statusCode, ok: r.ok, response_ms: r.responseMs, error: r.error,
    })))
    if (error) throw new Error(`uptime_checks: ${error.message}`)
  }

  const cutoff = new Date(now.getTime() - UPTIME_RETENTION_DAYS * 86_400_000).toISOString()
  const { error: delErr } = await sb.from('uptime_checks').delete().lt('checked_at', cutoff)
  if (delErr) throw new Error(`uptime_checks dọn dữ liệu cũ: ${delErr.message}`)

  const idToHost = new Map(domains.map(x => [x.id, x.hostname]))
  const since = new Date(now.getTime() - 3 * 86_400_000).toISOString()
  const { data: up, error: upErr } = await sb.from('uptime_checks')
    .select('domain_id, checked_at, status_code, ok, response_ms').gte('checked_at', since).order('checked_at')
  if (upErr) throw new Error(`uptime_checks: ${upErr.message}`)
  const uptime: UptimeCheck[] = (up ?? []).flatMap(r => {
    const hostname = idToHost.get(r.domain_id as string)
    return hostname ? [{ hostname, checkedAt: r.checked_at as string, statusCode: r.status_code as number | null, ok: r.ok as boolean, responseMs: r.response_ms as number | null }] : []
  })

  const { params, disabled } = await loadAlertConfig(sb)
  const alerts = await applyAlerts(sb, domains, lastDataDate(iso(now)), [], uptime, params, disabled, UPTIME_ALERT_SCOPE)
  const upCount = results.filter(x => x.r.ok).length
  return { checked: results.length, up: upCount, down: results.length - upCount, alerts }
}
