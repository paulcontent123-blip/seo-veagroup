// Nối lịch quét SEO (thay đổi 029) với DB. `sb` PHẢI là client service role.
import type { SupabaseClient } from '@supabase/supabase-js'
import { runWithAuto } from '../seo/autorun-io'
import { runScan } from '../seo/store'
import { dueSites, LAST_RUN_KEY, parseLastRun, parseSchedule, runBatch, SCHEDULE_KEY, type BatchResult, type LastRun, type ScanRef, type ScanSchedule } from './seo-schedule'

/** Đủ dài để thấy lần quét gần nhất của chu kỳ 7 ngày; web không có dòng nào trong khoảng này thì chắc chắn đến hạn. */
const LOOKBACK_DAYS = 14

/** Cài đặt lịch và lần chạy gần nhất. Dùng được với client phiên người dùng (thành viên đọc được app_settings). */
export async function loadScanSchedule(sb: SupabaseClient): Promise<{ schedule: ScanSchedule; last: LastRun | null }> {
  const { data, error } = await sb.from('app_settings').select('key, value').in('key', [SCHEDULE_KEY, LAST_RUN_KEY])
  if (error) throw new Error(`app_settings: ${error.message}`)
  const of = (k: string) => data?.find(r => r.key === k)?.value
  return { schedule: parseSchedule(of(SCHEDULE_KEY)), last: parseLastRun(of(LAST_RUN_KEY)) }
}

export async function loadDueSites(sb: SupabaseClient, schedule: ScanSchedule, now: number): Promise<string[]> {
  const since = new Date(now - LOOKBACK_DAYS * 86_400_000).toISOString()
  const [domains, scans] = await Promise.all([
    sb.from('domains').select('hostname').eq('status', 'active'),
    sb.from('seo_scans').select('site, started_at, status').gte('started_at', since).order('started_at', { ascending: false }).limit(1000),
  ])
  if (domains.error || scans.error) throw new Error((domains.error ?? scans.error)!.message)
  const refs: ScanRef[] = (scans.data ?? []).map(s => ({ site: s.site as string, startedAt: s.started_at as string, status: s.status as string }))
  return dueSites((domains.data ?? []).map(d => d.hostname as string), refs, schedule, now)
}

async function tally(sb: SupabaseClient, sites: string[], since: string) {
  const count = async (column: 'first_seen' | 'fixed_at' | 'reopened_at') => {
    const { count: n, error } = await sb.from('seo_issue_tracking').select('code', { count: 'exact', head: true }).in('site', sites).gte(column, since)
    if (error) console.error('[seo-scan] đếm', column, error.message)   // thiếu số đếm không làm hỏng cả đợt
    return error ? null : n   // không đếm được thì để null, không ghi 0
  }
  const [opened, fixed, reopened] = await Promise.all([count('first_seen'), count('fixed_at'), count('reopened_at')])
  return { opened, fixed, reopened }
}

/** Một lần cron gọi: chọn web đến hạn, quét, lưu kết quả. Không web nào đến hạn vẫn ghi `checkedAt` để biết lịch còn chạy. */
export async function runScheduledScan(sb: SupabaseClient, now: () => number = Date.now): Promise<{ paused: boolean; batch: BatchResult | null }> {
  const { schedule, last } = await loadScanSchedule(sb)
  const checkedAt = new Date(now()).toISOString()
  const due = await loadDueSites(sb, schedule, now())
  const batch = due.length ? await runBatch(due, schedule, {
    scan: (site, autoFix) => (autoFix ? runWithAuto(sb, site, null) : runScan(sb, site, null)),
    tally: (sites, since) => tally(sb, sites, since),
    now,
  }) : null
  // Đêm không có đợt mới thì giữ nguyên đợt trước, kể cả dấu "dữ liệu hỏng".
  const value: LastRun = batch ? { checkedAt, batch } : { ...last, checkedAt, batch: last?.batch ?? null }
  const { error } = await sb.from('app_settings').upsert({ key: LAST_RUN_KEY, value }, { onConflict: 'key' })
  if (error) throw new Error(`Lưu kết quả đợt quét: ${error.message}`)
  return { paused: schedule.paused, batch }
}
