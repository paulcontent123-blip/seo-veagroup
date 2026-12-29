import type { SupabaseClient } from '@supabase/supabase-js'
import { addDays, iso, lastDataDate } from '../dates'
import { buildLiveProvider, loadMode } from '../google/store'
import { MOCK_DAYS } from '../mock/generator'
import { resolveProvider, type ProviderEnv } from '../providers'
import type { DataProvider } from '../providers/types'
import type { GscDay } from '../types'
import { applyAlerts, loadAlertConfig, SYNC_ALERT_SCOPE, type AlertCounts, type DomainRef } from './alerts-io'
import { missingRange } from './plan-range'
import { mapLimit } from './pool'
import { withRetry } from './retry'
import { loadUptimeStats } from './uptime-read'

export const STALE_RUN_MINUTES = 15
const BATCH = 2000          // đo thực tế: 1000 dòng ~0,8 s, 3000 dòng ~1,1 s → lô lớn hiệu quả hơn
/** Từ khóa chỉ nạp N ngày gần nhất (số dòng lớn nhất, ít giá trị khi backfill sâu). */
export const QUERY_DAYS = 28
export const DOMAIN_CONCURRENCY = 3

export type SyncOutcome =
  | { kind: 'rejected'; status: 409 | 501; reason: string }
  | {
      kind: 'done'; runId: string; status: 'success' | 'partial' | 'failed'
      domains: { ok: number; failed: number }; rowsUpserted: number; durationMs: number
      slowest: { hostname: string; ms: number }[]
      alerts: AlertCounts; errors: { hostname: string; error: string }[]
      /** Lỗi lấy từ khóa theo trang; không làm đổi trạng thái đồng bộ. */
      pageQueryErrors: { hostname: string; error: string }[]
    }

async function upsertBatches(sb: SupabaseClient, table: string, rows: object[], onConflict: string) {
  for (let i = 0; i < rows.length; i += BATCH) {
    const chunk = rows.slice(i, i + BATCH)
    // Một lỗi mạng thoáng qua không được làm hỏng cả domain: thử lại (upsert idempotent nên an toàn).
    await withRetry(async () => {
      const { error } = await sb.from(table).upsert(chunk, { onConflict })
      if (error) throw new Error(`${table}: ${error.message}`)
    })
  }
}

/**
 * Thay toàn bộ từ khóa theo trang của một web. Ghi dòng mới trước, xóa dòng cũ sau:
 * lỗi giữa chừng thì không mất số cũ. Trả về số dòng đã ghi.
 */
export async function replacePageQueries(
  sb: SupabaseClient, provider: DataProvider, domain: DomainRef, from: string, to: string, stamp: string,
): Promise<number> {
  const rows = await provider.fetchGscPageQueries(domain.hostname, from, to)
  if (!rows) return 0
  await upsertBatches(sb, 'gsc_page_queries', rows.map(r => ({
    domain_id: domain.id, page: r.page, query: r.query, clicks: r.clicks, impressions: r.impressions,
    ctr: r.ctr, position: r.position, source: provider.kind === 'mock' ? 'mock' : 'gsc', synced_at: stamp,
  })), 'domain_id,page,query')
  await withRetry(async () => {
    const { error } = await sb.from('gsc_page_queries').delete().eq('domain_id', domain.id).lt('synced_at', stamp)
    if (error) throw new Error(`gsc_page_queries: ${error.message}`)
  })
  return rows.length
}

/** Đồng bộ một lần (UC-21). `sb` phải là client service role. */
export async function runSync(sb: SupabaseClient, env: ProviderEnv, now = new Date()): Promise<SyncOutcome> {
  const startedMs = Date.now()
  const today = iso(now)
  const dataEnd = lastDataDate(today)
  // Cài đặt trong Settings thắng biến môi trường: đã chuyển sang số thật thì luôn dùng Google.
  let provider: DataProvider
  if ((await loadMode(sb)) === 'live') {
    try { provider = await buildLiveProvider(sb) } catch (e) {
      return { kind: 'rejected', status: 501, reason: e instanceof Error ? e.message : 'Không kết nối được Google' }
    }
  } else {
    const resolved = resolveProvider(env, dataEnd)
    if (!resolved.ok) return { kind: 'rejected', status: resolved.status, reason: resolved.reason }
    provider = resolved.provider
  }
  const providerLabel = provider.kind

  // Khóa: dòng running quá hạn bị coi là treo; còn trong hạn thì từ chối chạy chồng.
  const staleBefore = new Date(now.getTime() - STALE_RUN_MINUTES * 60_000).toISOString()
  await sb.from('sync_runs').update({
    status: 'failed', finished_at: now.toISOString(), error: 'Bị treo quá hạn, đã bỏ qua',
  }).eq('status', 'running').lt('started_at', staleBefore)
  const { data: running } = await sb.from('sync_runs').select('id').eq('status', 'running').limit(1)
  if (running?.length) return { kind: 'rejected', status: 409, reason: 'Đang có một lần đồng bộ khác chạy.' }

  const { data: run, error: runErr } = await sb.from('sync_runs')
    .insert({ provider: providerLabel, triggered_by: 'cron', status: 'running' }).select('id').single()
  if (runErr || !run) throw new Error(`sync_runs: ${runErr?.message ?? 'không tạo được dòng chạy'}`)
  const runId = run.id as string

  let rows = 0
  const errors: { hostname: string; error: string }[] = []
  let okCount = 0
  const pageQueryErrors: { hostname: string; error: string }[] = []
  let alerts: AlertCounts = { opened: 0, updated: 0, resolved: 0, newCritical: [] }
  let fatal: string | null = null
  const timings: { hostname: string; ms: number }[] = []

  try {
    const { data: domainRows, error } = await sb.from('domains').select('id, hostname').eq('status', 'active').order('hostname')
    if (error) throw new Error(`domains: ${error.message}`)
    const domains = (domainRows ?? []) as DomainRef[]

    const { data: maps } = await sb.from('ga4_property_domains').select('property_id, domain_id')
    const propertyOf = new Map((maps ?? []).map(m => [m.domain_id as string, m.property_id as string]))

    const gscSource = provider.kind === 'mock' ? 'mock' : 'gsc'
    const ga4Source = provider.kind === 'mock' ? 'mock' : 'ga4'
    const queriesPerDay = Number(process.env.MOCK_QUERIES_PER_DAY ?? 60)

    await mapLimit(domains, DOMAIN_CONCURRENCY, async d => {
      const t0 = Date.now()
      try {
        const { data: last, error: lastErr } = await sb.from('gsc_daily').select('date')
          .eq('domain_id', d.id).order('date', { ascending: false }).limit(1)
        if (lastErr) throw new Error(`gsc_daily: ${lastErr.message}`)
        // Số thật: Google còn hiệu chỉnh vài ngày gần nhất nên lấy lại 3 ngày cuối.
        const overlap = provider.kind === 'live' ? 3 : 0
        const rangeFrom = (lastDate: string | null) =>
          missingRange(lastDate && overlap ? addDays(lastDate, -overlap) : lastDate, dataEnd, MOCK_DAYS)
        const lastGsc = (last?.[0]?.date as string | undefined) ?? null
        let ga4Range = rangeFrom(lastGsc)
        if (provider.kind === 'live') {
          // GA4 có thể có số dù Search Console chưa cấp quyền, nên tính khoảng thiếu riêng.
          const { data: g4, error: g4Err } = await sb.from('ga4_daily').select('date').eq('domain_id', d.id).order('date', { ascending: false }).limit(1)
          if (g4Err) throw new Error(`ga4_daily: ${g4Err.message}`)
          ga4Range = rangeFrom((g4?.[0]?.date as string | undefined) ?? null)
        }

        const range = rangeFrom(lastGsc)
        const gsc = range ? await provider.fetchGscDaily(d.hostname, range.from, range.to) : []
        const queryFrom = addDays(dataEnd, -(QUERY_DAYS - 1))
        const queries = !range || !gsc.length || range.to < queryFrom ? []
          : await provider.fetchGscQueries(d.hostname, range.from > queryFrom ? range.from : queryFrom, range.to, queriesPerDay)
        const ga4 = ga4Range ? await provider.fetchGa4Daily(d.hostname, ga4Range.from, ga4Range.to) : []

        // gsc_daily ghi CUỐI CÙNG: ngày cuối của nó quyết định khoảng thiếu lần sau.
        await upsertBatches(sb, 'gsc_queries', queries.map(r => ({
          domain_id: d.id, date: r.date, query: r.query, clicks: r.clicks, impressions: r.impressions,
          ctr: r.ctr, position: r.position, source: gscSource,
        })), 'domain_id,date,query')
        await upsertBatches(sb, 'ga4_daily', ga4.map(r => ({
          domain_id: d.id, date: r.date, property_id: propertyOf.get(d.id) ?? null, sessions: r.sessions,
          total_users: r.totalUsers, new_users: r.newUsers, engaged_sessions: r.engagedSessions,
          engagement_rate: r.engagementRate, avg_session_duration: r.avgSessionDuration, source: ga4Source,
        })), 'domain_id,date')
        await upsertBatches(sb, 'gsc_daily', gsc.map(r => ({
          domain_id: d.id, date: r.date, clicks: r.clicks, impressions: r.impressions,
          ctr: r.ctr, position: r.position, source: gscSource,
        })), 'domain_id,date')
        rows += gsc.length + queries.length + ga4.length
        okCount++
      } catch (e) {
        errors.push({ hostname: d.hostname, error: e instanceof Error ? e.message : String(e) })
      }
      // Tách riêng: lỗi ở phần này không làm web bị tính là đồng bộ hỏng.
      try {
        rows += await replacePageQueries(sb, provider, d, addDays(dataEnd, -(QUERY_DAYS - 1)), dataEnd, now.toISOString())
      } catch (e) {
        pageQueryErrors.push({ hostname: d.hostname, error: e instanceof Error ? e.message : String(e) })
      }
      timings.push({ hostname: d.hostname, ms: Date.now() - t0 })
    })

    // Cảnh báo: tính từ dữ liệu đang có trong DB (cả phần đã có từ trước), không chỉ phần vừa kéo.
    const { params, disabled } = await loadAlertConfig(sb)
    const lookback = 2 * Math.max(params.click_drop.window_days, params.position_drop.window_days) + 1
    const gscFrom = addDays(dataEnd, -lookback)
    const idToHost = new Map(domains.map(x => [x.id, x.hostname]))
    const gscRows: GscDay[] = []
    for (let from = 0; ; from += BATCH) {
      const { data, error } = await sb.from('gsc_daily').select('domain_id, date, clicks, impressions, ctr, position')
        .gte('date', gscFrom).lte('date', dataEnd).order('date').order('domain_id').range(from, from + BATCH - 1)
      if (error) throw new Error(`gsc_daily: ${error.message}`)
      for (const r of data ?? []) {
        const hostname = idToHost.get(r.domain_id as string)
        if (hostname) gscRows.push({ hostname, date: r.date as string, clicks: r.clicks as number, impressions: r.impressions as number, ctr: Number(r.ctr), position: Number(r.position) })
      }
      if (!data || data.length < BATCH) break
    }
    const uptime = await loadUptimeStats(sb, domains, params.site_down.consecutive)
    alerts = await applyAlerts(sb, domains, dataEnd, gscRows, uptime, params, disabled, SYNC_ALERT_SCOPE)
  } catch (e) {
    fatal = e instanceof Error ? e.message : String(e)
  }

  const status: 'success' | 'partial' | 'failed' = fatal ? 'failed' : errors.length ? 'partial' : 'success'
  const notes = [
    ...errors.map(e => `${e.hostname}: ${e.error}`),
    ...pageQueryErrors.map(e => `${e.hostname} (từ khóa theo trang): ${e.error}`),
  ]
  const summary = fatal ?? (notes.length ? notes.join('; ').slice(0, 1000) : null)
  await sb.from('sync_runs').update({
    status, finished_at: new Date().toISOString(), rows_upserted: rows, error: summary,
  }).eq('id', runId)

  const durationMs = Date.now() - startedMs
  const slowest = [...timings].sort((a, b) => b.ms - a.ms).slice(0, 3)
  console.log(`[cron/sync] ${status} trong ${durationMs} ms, ${rows} dòng, chậm nhất: ${slowest.map(x => `${x.hostname}=${x.ms}ms`).join(', ')}`)
  return { kind: 'done', runId, status, domains: { ok: okCount, failed: errors.length }, rowsUpserted: rows, durationMs, slowest, alerts, errors, pageQueryErrors }
}
