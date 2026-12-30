// Đọc/ghi bảng theo dõi lỗi (thay đổi 027). Chưa áp migration thì mọi hàm trả null hoặc bỏ qua, không làm hỏng lượt quét.
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { timedRows } from '../perf'
import { attachSpeed, speedObserved, type SpeedSample } from './speed-facts'
import { attachGoogle, googleObserved, type AuditPage, type SiteFacts } from './google-facts'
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
  const { data, error } = await timedRows('db.seo_tracking_summary', async () => await sb.rpc('seo_tracking_summary'),
    r => (r.error ? undefined : (r.data as unknown[] | null)?.length ?? 0))
  if (error) { if (missing(error)) return null; throw new Error(error.message) }
  return new Map(((data ?? []) as { site: string; fixed: number; open: number; reopened: number; high_fixed: number; high_open: number }[])
    .map(r => [r.site, { fixed: Number(r.fixed), open: Number(r.open), reopened: Number(r.reopened), highFixed: Number(r.high_fixed), highOpen: Number(r.high_open) }]))
}

export { summarize }

type Rows = PromiseLike<{ data: unknown; error: { message: string } | null }>

/** Đọc theo trang 1000 dòng. Đọc hỏng (chưa áp migration...) thì coi như không có số, chỉ ghi log. */
async function readFacts<T>(label: string, query: (from: number, to: number) => Rows): Promise<T[]> {
  try {
    // `await` để lỗi vẫn rơi vào catch bên dưới. Đo gộp mọi đợt 1000 dòng thành một dòng log.
    return await timedRows(`db.${label}`, async () => {
      const out: T[] = []
      for (let from = 0; ; from += 1000) {
        const { data, error } = await query(from, from + 999)
        if (error) throw new Error(error.message)
        const rows = (data ?? []) as T[]
        out.push(...rows)
        if (rows.length < 1000) return out
      }
    }, out => out.length)
  } catch (e) {
    console.error('[seo/google]', label, e instanceof Error ? e.message : e)
    return []
  }
}

interface IndexDbRow {
  site: string; url: string; verdict: string | null; coverage_state: string | null; google_canonical: string | null
  user_canonical: string | null; last_crawl_time: string | null; checked_at: string
}
interface QueryDbRow { domain_id: string; page: string; query: string; clicks: number; impressions: number; position: number | string; synced_at: string; domains: { hostname: string } | null }

/** Số liệu Google đã đồng bộ, theo từng web. Bỏ dòng mô phỏng (NT-1). */
export async function loadGoogleFacts(sb: SupabaseClient, site?: string): Promise<Map<string, SiteFacts>> {
  const out = new Map<string, SiteFacts>()
  const of = (s: string) => { const f: SiteFacts = out.get(s) ?? { index: new Map(), queries: [] }; out.set(s, f); return f }

  const index = async () => {
    const rows = await readFacts<IndexDbRow>('seo_index_status', (from, to) => {
      const q = sb.from('seo_index_status').select('site, url, verdict, coverage_state, google_canonical, user_canonical, last_crawl_time, checked_at')
      return (site ? q.eq('site', site) : q).order('site').order('url').range(from, to)
    })
    for (const r of rows) {
      if (!r.verdict) continue
      of(r.site).index.set(r.url, {
        verdict: r.verdict, coverageState: r.coverage_state, googleCanonical: r.google_canonical,
        userCanonical: r.user_canonical, lastCrawlTime: r.last_crawl_time, checkedAt: r.checked_at,
      })
    }
  }

  const queries = async () => {
    // Tên web lấy kèm qua khóa ngoại: một lượt gọi, không phải đọc domains trước rồi mới đọc từ khóa.
    const rows = await readFacts<QueryDbRow>('gsc_page_queries', (from, to) => {
      const q = sb.from('gsc_page_queries').select('domain_id, page, query, clicks, impressions, position, synced_at, domains!inner(hostname)').eq('source', 'gsc')
      return (site ? q.eq('domains.hostname', site) : q).order('domain_id').order('page').order('query').range(from, to)
    })
    // Chỉ lấy đợt đồng bộ mới nhất của mỗi web, phòng khi dòng cũ chưa xóa được.
    const latest = new Map<string, number>()
    for (const r of rows) latest.set(r.domain_id, Math.max(latest.get(r.domain_id) ?? 0, Date.parse(r.synced_at)))
    for (const r of rows) {
      const host = r.domains?.hostname
      if (!host || Date.parse(r.synced_at) !== latest.get(r.domain_id)) continue
      of(host).queries.push({ page: r.page, query: r.query, clicks: r.clicks, impressions: r.impressions, position: Number(r.position), syncedAt: r.synced_at })
    }
  }

  await Promise.all([index(), queries()])
  return out
}

interface SpeedDbRow {
  site: string; url: string; tested_at: string; performance: number | string | null; lcp_ms: number | string | null
  cls: number | string | null; fcp_ms?: number | string | null; tbt_ms?: number | string | null; images: unknown; tips: unknown; field: unknown; error: string | null
}
const IMAGES = z.array(z.object({ url: z.string(), bytes: z.number() }))
const TIPS = z.array(z.object({ id: z.string(), title: z.string() }))
const FIELD = z.object({ lcpMs: z.number().nullable(), cls: z.number().nullable() })
/** Thiếu số giữ là null, không đổi thành 0. */
const numberOrNull = (v: number | string | null | undefined) => (v === null || v === undefined || v === ''|| !Number.isFinite(Number(v)) ? null : Number(v))

/** Số đo tốc độ (035), theo từng web. Chưa áp migration thì coi như không có số. */
export async function loadSpeedFacts(sb: SupabaseClient, site?: string): Promise<Map<string, SpeedSample[]>> {
  const rows = await readFacts<SpeedDbRow>('seo_speed', (from, to) => {
    const q = sb.from('seo_speed').select('site, url, tested_at, performance, lcp_ms, cls, fcp_ms, tbt_ms, images, tips, field, error')
    return (site ? q.eq('site', site) : q).order('site').order('url').order('tested_at').range(from, to)
  })
  const out = new Map<string, SpeedSample[]>()
  for (const r of rows) {
    const list = out.get(r.site) ?? []
    out.set(r.site, list)
    list.push({
      url: r.url, testedAt: r.tested_at, performance: numberOrNull(r.performance), lcpMs: numberOrNull(r.lcp_ms), cls: numberOrNull(r.cls),
      fcpMs: numberOrNull(r.fcp_ms), tbtMs: numberOrNull(r.tbt_ms),
      images: IMAGES.safeParse(r.images).data ?? null, tips: TIPS.safeParse(r.tips).data ?? [], field: FIELD.safeParse(r.field).data ?? null,
      error: r.error,
    })
  }
  return out
}

interface ScanResult { pages: PageData[]; site: SiteChecks | null; sitemapSince?: Record<string, string> }

/**
 * Ghi nhận sau một lượt quét thành công: đối chiếu lỗi hiện tại với bảng theo dõi.
 * Không ném lỗi: ghi nhận hỏng thì lượt quét vẫn thành công, chỉ thiếu số đo lần này.
 */
export async function recordTracking(sb: SupabaseClient, site: string, result: ScanResult, at: string): Promise<{ changed: number } | null> {
  try {
    const previous = await loadTracking(sb, site)
    if (previous === null) return null
    const isOk = (p: PageData) => !(p.error || p.status === null || p.status >= 400)
    const pages: AuditPage[] = result.pages.map(p => ({ ...p, sitemapSince: result.sitemapSince?.[p.url] }))
    const [google, speed] = await Promise.all([loadGoogleFacts(sb, site), loadSpeedFacts(sb, site)])
    attachGoogle(pages, google.get(site))
    attachSpeed(pages, speed.get(site))
    const current = findIssues(pages, result.site)
    const diff = diffIssues(previous, current, {
      google: googleObserved(pages),
      speed: speedObserved(pages),
      okPaths: new Set(result.pages.filter(isOk).map(p => p.path)),
      allPaths: new Set(result.pages.map(p => p.path)),
      siteChecked: result.site ? siteKnownFor(result.site) : false,
    }, at)

    let attributed = new Map<string, TrackRow>()
    if (diff.newlyFixed.length) {
      const { data } = await sb.from('seo_overrides').select('id, path, field, applied_at').eq('site', site).eq('status', 'applied')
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
