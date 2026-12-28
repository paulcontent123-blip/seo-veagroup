// Đọc/ghi bảng theo dõi lỗi (thay đổi 027). Chưa áp migration thì mọi hàm trả null hoặc bỏ qua, không làm hỏng lượt quét.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { PageData } from './parse'
import { findIssues } from './rules'
import type { SiteChecks } from './site-checks'
import { attributeFixes, diffIssues, keyOf, siteKnownFor, summarize, type OverrideRef, type Progress, type TrackRow } from './tracking'

const TABLE = 'seo_issue_tracking'
const COLS = 'code, path, url, severity, message, current, status, first_seen, last_seen, fixed_at, reopened_at, reopen_count, unseen_scans, fixed_via, override_id'

/** Bảng hoặc hàm chưa có (chưa áp migration). */
const missing = (e: { message: string; code?: string } | null) => !!e && (e.code === '42P01' || e.code === '42883' || e.code === 'PGRST205' || e.code === 'PGRST202' || /seo_issue_tracking|seo_tracking_summary/.test(e.message))

/* eslint-disable @typescript-eslint/no-explicit-any */
const fromDb = (r: any): TrackRow => ({
  code: r.code, path: r.path, url: r.url, severity: r.severity, message: r.message ?? '', current: r.current, status: r.status,
  firstSeen: r.first_seen, lastSeen: r.last_seen, fixedAt: r.fixed_at, reopenedAt: r.reopened_at, reopenCount: r.reopen_count,
  unseenScans: r.unseen_scans, fixedVia: r.fixed_via, overrideId: r.override_id,
})
const toDb = (site: string, r: TrackRow) => ({
  site, code: r.code, path: r.path, url: r.url, severity: r.severity, message: r.message.slice(0, 500), current: r.current ? r.current.slice(0, 1000) : null,
  status: r.status, first_seen: r.firstSeen, last_seen: r.lastSeen, fixed_at: r.fixedAt, reopened_at: r.reopenedAt, reopen_count: r.reopenCount,
  unseen_scans: r.unseenScans, fixed_via: r.fixedVia, override_id: r.overrideId,
})
/* eslint-enable @typescript-eslint/no-explicit-any */

/** Toàn bộ lỗi đang theo dõi của một web; null nếu chưa áp migration. */
export async function loadTracking(sb: SupabaseClient, site: string): Promise<TrackRow[] | null> {
  const out: TrackRow[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from(TABLE).select(COLS).eq('site', site).order('code').order('url').range(from, from + 999)
    if (error) { if (missing(error)) return null; throw new Error(error.message) }
    out.push(...(data ?? []).map(fromDb))
    if (!data || data.length < 1000) return out
  }
}

/** Tiến độ từng web cho trang Audit; null nếu chưa áp migration. */
export async function loadTrackingSummary(sb: SupabaseClient): Promise<Map<string, Progress> | null> {
  const { data, error } = await sb.rpc('seo_tracking_summary')
  if (error) { if (missing(error)) return null; throw new Error(error.message) }
  return new Map(((data ?? []) as { site: string; fixed: number; open: number; reopened: number; high_fixed: number; high_open: number }[])
    .map(r => [r.site, { fixed: Number(r.fixed), open: Number(r.open), reopened: Number(r.reopened), highFixed: Number(r.high_fixed), highOpen: Number(r.high_open) }]))
}

export { summarize }

interface ScanResult { pages: PageData[]; site: SiteChecks | null }

/**
 * Ghi nhận sau một lượt quét thành công: đối chiếu lỗi hiện tại với bảng theo dõi.
 * Không ném lỗi: ghi nhận hỏng thì lượt quét vẫn thành công, chỉ thiếu số đo lần này.
 */
export async function recordTracking(sb: SupabaseClient, site: string, result: ScanResult, at: string): Promise<{ changed: number } | null> {
  try {
    const previous = await loadTracking(sb, site)
    if (previous === null) return null
    const isOk = (p: PageData) => !(p.error || p.status === null || p.status >= 400)
    const current = findIssues(result.pages, result.site)
    const diff = diffIssues(previous, current, {
      okPaths: new Set(result.pages.filter(isOk).map(p => p.path)),
      allPaths: new Set(result.pages.map(p => p.path)),
      siteChecked: result.site ? siteKnownFor(result.site) : false,
    }, at)

    let attributed = new Map<string, TrackRow>()
    if (diff.newlyFixed.length) {
      const since = diff.newlyFixed.reduce((m, r) => (r.lastSeen < m ? r.lastSeen : m), diff.newlyFixed[0].lastSeen)
      const { data } = await sb.from('seo_overrides').select('id, path, field, applied_at').eq('site', site).eq('status', 'applied').gte('applied_at', since)
      const overrides: OverrideRef[] = ((data ?? []) as { id: string; path: string; field: string; applied_at: string }[])
        .map(o => ({ id: o.id, path: o.path, field: o.field, appliedAt: o.applied_at }))
      attributed = new Map(attributeFixes(diff.newlyFixed, overrides).map(r => [keyOf(r.code, r.url), r]))
    }
    const rows = diff.rows.map(r => attributed.get(keyOf(r.code, r.url)) ?? r)

    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await sb.from(TABLE).upsert(rows.slice(i, i + 500).map(r => toDb(site, r)), { onConflict: 'site,code,url' })
      if (error) throw new Error(error.message)
    }
    return { changed: rows.length }
  } catch (e) {
    console.error('[seo/tracking]', site, e instanceof Error ? e.message : e)
    return null
  }
}
