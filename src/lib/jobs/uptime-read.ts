// Đọc số đo uptime cho luật cảnh báo: ưu tiên để database gộp; chưa áp migration thì đọc dòng thô có phân trang.
import type { SupabaseClient } from '@supabase/supabase-js'
import { uptimeStats, type UptimeStats } from '../rules/alerts'
import type { UptimeCheck } from '../types'
import type { DomainRef } from './alerts-io'

export const UPTIME_ALERT_DAYS = 3
const PAGE = 1000

interface RawCheck { checked_at: string; status_code: number | null; ok: boolean; response_ms: number | null }
interface StatsRow { domain_id: string; ok_count: number; ok_avg_ms: number | null; has_ok: boolean; tail: RawCheck[] }

/** Hàm SQL chưa được tạo (chưa áp migration). */
export const missingFunction = (e: { code?: string } | null) => e?.code === 'PGRST202' || e?.code === '42883'

const toCheck = (hostname: string, r: RawCheck): UptimeCheck => ({
  hostname, checkedAt: r.checked_at, statusCode: r.status_code, ok: r.ok, responseMs: r.response_ms,
})

export async function loadUptimeStats(sb: SupabaseClient, domains: DomainRef[], tail: number, now = new Date()): Promise<Map<string, UptimeStats>> {
  const since = new Date(now.getTime() - UPTIME_ALERT_DAYS * 86_400_000).toISOString()
  const hostOf = new Map(domains.map(d => [d.id, d.hostname]))

  const { data, error } = await sb.rpc('uptime_alert_stats', { p_since: since, p_tail: tail })
  if (!error) {
    return new Map(((data ?? []) as StatsRow[]).flatMap(r => {
      const hostname = hostOf.get(r.domain_id)
      return hostname ? [[hostname, {
        okCount: r.ok_count, okAvgMs: r.ok_avg_ms, hasOk: r.has_ok, tail: (r.tail ?? []).map(c => toCheck(hostname, c)),
      }] as const] : []
    }))
  }
  if (!missingFunction(error)) throw new Error(`uptime_alert_stats: ${error.message}`)

  const byHost = new Map<string, UptimeCheck[]>()
  for (let from = 0; ; from += PAGE) {
    const page = await sb.from('uptime_checks').select('domain_id, checked_at, status_code, ok, response_ms')
      .gte('checked_at', since).order('checked_at').order('domain_id').range(from, from + PAGE - 1)
    if (page.error) throw new Error(`uptime_checks: ${page.error.message}`)
    for (const r of (page.data ?? []) as (RawCheck & { domain_id: string })[]) {
      const hostname = hostOf.get(r.domain_id)
      if (!hostname) continue
      const list = byHost.get(hostname)
      if (list) list.push(toCheck(hostname, r))
      else byHost.set(hostname, [toCheck(hostname, r)])
    }
    if ((page.data?.length ?? 0) < PAGE) break
  }
  return new Map([...byHost].map(([h, list]) => [h, uptimeStats(list, tail)]))
}
