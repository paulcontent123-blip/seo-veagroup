// Hỏi Google trạng thái index của các trang đã quét. Chạy trong lịch đồng bộ, sau phần số liệu.
// Không hỏi được (hết hạn mức, thiếu quyền, lỗi mạng) thì giữ nguyên trạng thái cũ, không ghi gì.
import type { SupabaseClient } from '@supabase/supabase-js'
import { GoogleApiError, INSPECT_TIMEOUT_MS, inspectUrl, listGscSites, type IndexResult } from '../google/api'
import { getAccessToken } from '../google/auth'
import { loadMode, loadServiceAccount } from '../google/store'
import { matchGscSite } from '../providers/live'

export const RECHECK_DAYS = 7
/** Lịch đồng bộ chạy 2 lần mỗi ngày (06:00 và 12:00 giờ Việt Nam). */
export const RUNS_PER_CYCLE = 2 * RECHECK_DAYS
const FORBIDDEN_LIMIT = 3
export const INDEX_BUDGET_MS = 45_000
/** Đồng bộ cộng hỏi index phải xong trong khoảng này (route bị cắt ở 300 giây). */
export const ROUTE_LIMIT_MS = 250_000
const CONCURRENCY = 4
const PAGE = 1000

export interface ScannedPage { site: string; url: string }
export interface CheckedPage extends ScannedPage { checked_at: string }
export interface IndexStatusRow extends ScannedPage {
  verdict: string; coverage_state: string | null; google_canonical: string | null
  user_canonical: string | null; last_crawl_time: string | null; checked_at: string
}

export interface Inspector {
  /** Property Search Console của web; null nếu tài khoản không đọc được. */
  siteFor(site: string): string | null
  inspect(siteUrl: string, url: string): Promise<IndexResult>
}

export interface IndexDeps {
  clock: () => number
  /** Số lần chạy trong một vòng 7 ngày; mặc định RUNS_PER_CYCLE. */
  runsPerCycle?: number
  isLive(): Promise<boolean>
  loadPages(): Promise<ScannedPage[]>
  loadChecked(): Promise<CheckedPage[]>
  connect(): Promise<Inspector>
  save(row: IndexStatusRow): Promise<void>
}

export interface IndexReport {
  checked: number
  /** Trang đến hạn nhưng lần này chưa hỏi được (không tính web thiếu quyền). */
  remaining: number
  failed: number
  noAccess: string[]
  errors: string[]
  skipped?: string
}

/** Ngân sách còn lại cho bước hỏi index, chừa chỗ cho lượt hỏi đang dở. */
export const indexBudget = (elapsedMs: number) =>
  Math.max(0, Math.min(INDEX_BUDGET_MS, ROUTE_LIMIT_MS - elapsedMs - INSPECT_TIMEOUT_MS))

const key = (p: ScannedPage) => JSON.stringify([p.site, p.url])

/** Trang chưa hỏi trong 7 ngày: chưa hỏi lần nào đi trước, rồi tới lâu nhất. */
export function pickDue(pages: ScannedPage[], checked: CheckedPage[], now: number): ScannedPage[] {
  const last = new Map(checked.map(c => [key(c), Date.parse(c.checked_at)]))
  const before = now - RECHECK_DAYS * 86_400_000
  return pages.filter(p => (last.get(key(p)) ?? 0) <= before)
    .sort((a, b) => (last.get(key(a)) ?? 0) - (last.get(key(b)) ?? 0))
}

/** Địa chỉ có nằm trong property không. Ngoài property thì Google trả 403, không phải do thiếu quyền cả web. */
export function inProperty(siteUrl: string, url: string): boolean {
  try {
    const u = new URL(url)
    if (!siteUrl.startsWith('sc-domain:')) return u.href.startsWith(siteUrl)
    const domain = siteUrl.slice('sc-domain:'.length)
    return u.hostname === domain || u.hostname.endsWith(`.${domain}`)
  } catch { return false }
}

/** Không bao giờ ném lỗi: lỗi nằm trong báo cáo trả về. */
export async function runIndexStatus(deps: IndexDeps, budgetMs = INDEX_BUDGET_MS): Promise<IndexReport> {
  const report: IndexReport = { checked: 0, remaining: 0, failed: 0, noAccess: [], errors: [] }
  const noAccess = new Set<string>()
  const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
  const note = (m: string) => { if (report.errors.length < 5 && !report.errors.includes(m)) report.errors.push(m) }
  try {
    const deadline = deps.clock() + budgetMs
    if (budgetMs <= 0) return { ...report, skipped: 'Hết thời gian sau khi đồng bộ' }
    if (!(await deps.isLive())) return { ...report, skipped: 'Đang dùng số mô phỏng' }
    const pages = await deps.loadPages()
    const due = pickDue(pages, await deps.loadChecked(), deps.clock())
    report.remaining = due.length
    if (!due.length) return report

    const google = await deps.connect()
    for (const p of due) if (!google.siteFor(p.site)) noAccess.add(p.site)
    const queue = due.filter(p => !noAccess.has(p.site))
    // Rải đều: mỗi lần chạy chỉ hỏi một phần, để đủ một vòng trong 7 ngày.
    const cap = Math.ceil(pages.filter(p => google.siteFor(p.site)).length / (deps.runsPerCycle ?? RUNS_PER_CYCLE))
    const exhausted = new Set<string>()
    const answered = new Set<string>()
    const forbidden = new Map<string, number>()
    let next = 0
    let inFlight = 0
    // Chỉ lượt hỏi được mới tính vào phần của lần này, nên trang lỗi mãi không chiếm chỗ trang khác.
    const worker = async () => {
      while (next < queue.length && report.checked + inFlight < cap && deps.clock() < deadline) {
        const p = queue[next++]
        const siteUrl = google.siteFor(p.site)
        if (!siteUrl || noAccess.has(p.site) || exhausted.has(p.site)) continue
        if (!inProperty(siteUrl, p.url)) {
          report.failed++
          note(`${p.site}: ${p.url} nằm ngoài property ${siteUrl}`)
          continue
        }
        inFlight++
        try {
          const r = await google.inspect(siteUrl, p.url)
          answered.add(p.site)
          noAccess.delete(p.site)
          await deps.save({
            site: p.site, url: p.url, verdict: r.verdict, coverage_state: r.coverageState, google_canonical: r.googleCanonical,
            user_canonical: r.userCanonical, last_crawl_time: r.lastCrawlTime, checked_at: new Date(deps.clock()).toISOString(),
          })
          report.checked++
        } catch (e) {
          report.failed++
          note(`${p.site}: ${message(e)}`)
          // Hạn mức và quyền tính theo từng web: chỉ dừng web đó.
          if (e instanceof GoogleApiError && e.status === 429) exhausted.add(p.site)
          if (e instanceof GoogleApiError && e.status === 403) {
            // Một lần 403 có thể chỉ do địa chỉ đó; nhiều lần mà chưa hỏi được trang nào mới là thiếu quyền.
            const n = (forbidden.get(p.site) ?? 0) + 1
            forbidden.set(p.site, n)
            if (n >= FORBIDDEN_LIMIT && !answered.has(p.site)) noAccess.add(p.site)
          }
        } finally {
          inFlight--
        }
      }
    }
    await Promise.all(Array.from({ length: CONCURRENCY }, worker))
    // Web ít trang: mọi trang đến hạn đều bị 403 thì cũng là thiếu quyền.
    for (const [site, n] of forbidden) {
      if (!answered.has(site) && n === queue.filter(p => p.site === site).length) noAccess.add(site)
    }
    report.remaining = due.filter(p => !noAccess.has(p.site)).length - report.checked
  } catch (e) {
    note(message(e))
  }
  report.noAccess = [...noAccess]
  return report
}

type Result = PromiseLike<{ data: unknown; error: { message: string } | null }>

async function readAll<T>(table: string, query: (from: number, to: number) => Result): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await query(from, from + PAGE - 1)
    if (error) throw new Error(`${table}: ${error.message}`)
    const rows = (data ?? []) as T[]
    out.push(...rows)
    if (rows.length < PAGE) return out
  }
}

/** Bản thật. `sb` phải là client service role. */
export function indexDeps(sb: SupabaseClient): IndexDeps {
  const domains = async () => {
    const { data, error } = await sb.from('domains').select('hostname, gsc_site_url').eq('status', 'active')
    if (error) throw new Error(`domains: ${error.message}`)
    return (data ?? []) as { hostname: string; gsc_site_url: string | null }[]
  }

  return {
    clock: Date.now,
    isLive: async () => (await loadMode(sb)) === 'live',
    async loadPages() {
      const hosts = (await domains()).map(d => d.hostname)
      return readAll<ScannedPage>('seo_pages', (from, to) =>
        sb.from('seo_pages').select('site, url').eq('status', 200).in('site', hosts).order('site').order('url').range(from, to))
    },
    loadChecked: () => readAll<CheckedPage>('seo_index_status', (from, to) =>
      sb.from('seo_index_status').select('site, url, checked_at').order('site').order('url').range(from, to)),
    async connect() {
      const sa = await loadServiceAccount(sb)
      if (!sa) throw new Error('Chưa lưu khóa service account ở Settings')
      const client = { token: await getAccessToken(sa) }
      const accessible = new Set((await listGscSites(client)).map(s => s.siteUrl))
      const configured = new Map((await domains()).map(d => [d.hostname, d.gsc_site_url]))
      return {
        siteFor: site => matchGscSite(site, configured.get(site) ?? null, accessible),
        inspect: (siteUrl, url) => inspectUrl(client, siteUrl, url),
      }
    },
    async save(row) {
      const { error } = await sb.from('seo_index_status').upsert(row, { onConflict: 'site,url' })
      if (error) throw new Error(`seo_index_status: ${error.message}`)
    },
  }
}
