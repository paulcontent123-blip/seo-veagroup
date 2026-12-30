// Đọc/ghi kết quả quét. Dùng được với client phiên người dùng (RLS) lẫn service role (script audit-all).
import type { SupabaseClient } from '@supabase/supabase-js'
import { timedRows } from '../perf'
import { crawlSite, type Target } from './crawl'
import { attachGoogle, type AuditPage } from './google-facts'
import type { PageData, PageExtra } from './parse'
import type { SiteChecks } from './site-checks'
import { attachSpeed } from './speed-facts'
import { loadGoogleFacts, loadSpeedFacts, recordTracking } from './tracking-io'

export const DEMO_SITE = 'demo'
export const appBaseUrl = () => process.env.APP_BASE_URL || 'http://localhost:3000'

/** Mục tiêu quét của một site: web thật đi qua lớp chặn; site mẫu dùng APP_BASE_URL. */
export function targetFor(site: string): Target {
  return site === DEMO_SITE
    ? { base: new URL(appBaseUrl()), root: '/demo-site', trusted: true }
    : { base: new URL(`https://${site}`) }
}

export interface ScanRow { site: string; startedAt: string; status: 'running' | 'success' | 'failed'; pages: number; notes: string[]; error: string | null }

const toRow = (site: string, p: PageData, at: string) => ({
  site, url: p.url, path: p.path, status: p.status, error: p.error, title: p.title, description: p.description, h1: p.h1,
  canonical: p.canonical, robots: p.robots, og_title: p.ogTitle, has_og_image: p.hasOgImage, jsonld: p.jsonld,
  images: p.images, images_no_alt: p.imagesNoAlt, text_sample: p.textSample, scanned_at: at,
})

/* eslint-disable @typescript-eslint/no-explicit-any */
const fromRow = (r: any): PageData => ({
  url: r.url, path: r.path, status: r.status, error: r.error, title: r.title, description: r.description, h1: r.h1 ?? [],
  canonical: r.canonical, robots: r.robots, ogTitle: r.og_title, hasOgImage: r.has_og_image, jsonld: r.jsonld ?? [],
  images: r.images, imagesNoAlt: r.images_no_alt, textSample: r.text_sample ?? '',
})
const scanRow = (r: any): ScanRow => ({
  site: r.site, startedAt: r.started_at, status: r.status, pages: r.pages, notes: r.notes ?? [], error: r.error,
})
/* eslint-enable @typescript-eslint/no-explicit-any */

/** Quét một site rồi thay toàn bộ trang đã lưu của site đó. Quét hỏng thì giữ dữ liệu cũ. */
export async function runScan(sb: SupabaseClient, site: string, userId: string | null): Promise<{ pages: number } | { error: string }> {
  const { data: scan, error } = await sb.from('seo_scans').insert({ site, started_by: userId }).select('id, started_at').single()
  if (error || !scan) return { error: error?.message ?? 'Không tạo được lượt quét' }
  const finish = (patch: object) => sb.from('seo_scans').update({ finished_at: new Date().toISOString(), ...patch }).eq('id', scan.id)
  try {
    const result = await crawlSite(targetFor(site))
    const at = new Date().toISOString()
    const rows = [...new Map(result.pages.map(p => [p.url, toRow(site, p, at)])).values()]
    const up = await sb.from('seo_pages').upsert(rows, { onConflict: 'site,url' })
    if (up.error) throw new Error(up.error.message)
    const del = await sb.from('seo_pages').delete().eq('site', site).lt('scanned_at', at)
    if (del.error) throw new Error(del.error.message)
    const sitemapSince = await trackSitemap(sb, site, result.pages, at)
    const checks: Checks = { site: result.site, pages: Object.fromEntries(result.pages.flatMap(p => p.extra ? [[p.url, p.extra]] : [])), sitemapSince }
    const done = await finish({ status: 'success', pages: rows.length, notes: result.notes, checks })
    // Chưa áp migration cột `checks`: vẫn ghi nhận lượt quét, chỉ thiếu các kiểm tra mới.
    if (done.error) await finish({ status: 'success', pages: rows.length, notes: result.notes })
    // Thay đổi 029: chỉ `checks` của lượt mới nhất được đọc (loadChecks), nên dọn của lượt cũ để trang Audit không đọc thừa ngày càng nhiều.
    // So `started_at` thay vì "khác id này": hai lượt chạy chồng nhau thì lượt cũ kết thúc sau không được xóa dữ kiện của lượt mới.
    else await sb.from('seo_scans').update({ checks: {} }).eq('site', site).lt('started_at', scan.started_at).neq('checks', '{}')
    // Thay đổi 027: ghi nhận lỗi nào mới, đã sửa, quay lại. Không bao giờ làm hỏng lượt quét.
    await recordTracking(sb, site, { pages: result.pages, site: result.site, sitemapSince }, at)
    return { pages: rows.length }
  } catch (e) {
    const message = (e instanceof Error ? e.message : String(e)).slice(0, 500)
    await finish({ status: 'failed', error: message })
    return { error: message }
  }
}

interface Checks { site?: SiteChecks; pages?: Record<string, PageExtra>; sitemapSince?: Record<string, string> }

/** Địa chỉ đã có trong sitemap từ trước khi bắt đầu ghi ngày. */
const BEFORE_TRACKING = '1970-01-01T00:00:00.000Z'

/** Ngày đầu thấy từng địa chỉ trong sitemap, cộng dồn qua các lượt quét. Không đọc được lượt trước thì không ghi. */
async function trackSitemap(sb: SupabaseClient, site: string, pages: PageData[], at: string): Promise<Record<string, string> | undefined> {
  try {
    const prev = (await loadChecks(sb, site)).get(site)
    const since = { ...prev?.sitemapSince }
    for (const p of pages) {
      if (p.extra?.inSitemap) since[p.url] ??= prev?.pages?.[p.url]?.inSitemap ? BEFORE_TRACKING : at
    }
    return since
  } catch { return undefined }
}

/** Dữ kiện của lượt quét thành công gần nhất từng site. Chưa áp migration thì coi như không có. */
async function loadChecks(sb: SupabaseClient, site?: string): Promise<Map<string, Checks>> {
  let q = sb.from('seo_scans').select('site, checks').eq('status', 'success').order('started_at', { ascending: false }).limit(site ? 1 : 300)
  if (site) q = q.eq('site', site)
  const { data, error } = await timedRows('db.seo_scans.checks', async () => await q, r => (r.error ? undefined : r.data?.length ?? 0))
  const out = new Map<string, Checks>()
  if (error) {
    if (/checks/.test(error.message)) return out
    throw new Error(error.message)
  }
  for (const r of data ?? []) if (!out.has(r.site as string)) out.set(r.site as string, (r.checks ?? {}) as Checks)
  return out
}

/** Trang đã quét kèm dữ kiện cấp website, số liệu Google và số đo tốc độ, để truyền vào findIssues. */
export async function loadAudit(sb: SupabaseClient, site?: string, opts: { text?: boolean } = {}) {
  const [rows, checks, google, speed] = await Promise.all([
    loadPages(sb, site, opts.text ?? true), loadChecks(sb, site), loadGoogleFacts(sb, site), loadSpeedFacts(sb, site),
  ])
  const bySite = new Map<string, AuditPage[]>()
  for (const r of rows) {
    const c = checks.get(r.site)
    const page: AuditPage = r.page
    page.extra = c?.pages?.[page.url]
    page.sitemapSince = c?.sitemapSince?.[page.url]
    const list = bySite.get(r.site)
    if (list) list.push(page); else bySite.set(r.site, [page])
  }
  for (const [s, pages] of bySite) { attachGoogle(pages, google.get(s)); attachSpeed(pages, speed.get(s)) }
  return { rows, siteChecks: new Map([...checks].map(([k, v]) => [k, v.site ?? null])) }
}

/** Cột đủ cho việc tìm lỗi; `text_sample` (đoạn chữ của trang) chỉ cần khi soạn bản nháp đề xuất. */
const PAGE_COLS = 'site, url, path, status, error, title, description, h1, canonical, robots, og_title, has_og_image, jsonld, images, images_no_alt'

function loadPages(sb: SupabaseClient, site: string | undefined, text: boolean): Promise<{ site: string; page: PageData }[]> {
  // Đo gộp mọi đợt 1000 dòng thành một dòng log.
  return timedRows('db.seo_pages', async () => {
    const out: { site: string; page: PageData }[] = []
    for (let from = 0; ; from += 1000) {
      let q = sb.from('seo_pages').select(text ? `${PAGE_COLS}, text_sample` : PAGE_COLS).order('site').order('url').range(from, from + 999)
      if (site) q = q.eq('site', site)
      const { data, error } = await q
      if (error) throw new Error(error.message)
      for (const r of (data ?? []) as unknown as { site: string }[]) out.push({ site: r.site, page: fromRow(r) })
      if (!data || data.length < 1000) return out
    }
  }, rows => rows.length)
}

/** Lượt quét gần nhất của từng site. */
export async function loadLatestScans(sb: SupabaseClient, site?: string): Promise<Map<string, ScanRow>> {
  let q = sb.from('seo_scans').select('site, started_at, status, pages, notes, error').order('started_at', { ascending: false }).limit(site ? 1 : 300)
  if (site) q = q.eq('site', site)
  const { data, error } = await q
  if (error) throw new Error(error.message)
  const out = new Map<string, ScanRow>()
  for (const r of data ?? []) if (!out.has(r.site as string)) out.set(r.site as string, scanRow(r))
  return out
}
