// Đo tốc độ các trang quan trọng (thay đổi 035). `sb` PHẢI là client service role khi đo; đọc trạng thái thì client phiên cũng được.
// Phụ thuộc (đồng hồ, database, PageSpeed) truyền từ ngoài để test được.
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { runPagespeed, type SpeedResult } from '../google/pagespeed'
import { pageKey } from '../seo/google-facts'
import { speedState, type SpeedSample } from '../seo/speed-facts'
import { DEMO_SITE } from '../seo/store'
import { loadGoogleFacts, loadSpeedFacts } from '../seo/tracking-io'

export const SPEED_RUN_KEY = 'seo_speed_last_run'
const PAGES_PER_SITE = 5
const KEEP = 12
const CONCURRENCY = 4
const HOUR = 3_600_000
const DAY = 24 * HOUR
/** Lịch: không nhận trang mới sau 220 giây (mỗi lượt đo tối đa 60 giây, route tối đa 300 giây). */
const SCHEDULED_BUDGET_MS = 220_000
/** Nút "Đo ngay": phải xong trong 120 giây. */
const MANUAL_BUDGET_MS = 50_000
const MANUAL_SKIP_MS = HOUR

export interface ScannedPage { site: string; url: string; path: string }
/** Số click 28 ngày của từng web, theo `pageKey` của trang. */
export type SiteClicks = Map<string, Map<string, number>>

export interface SpeedStore {
  hasTable(): Promise<boolean>
  activeSites(): Promise<string[]>
  /** Trang quét được bình thường (200) của các web. */
  pages(sites: string[]): Promise<ScannedPage[]>
  clicks(sites: string[]): Promise<SiteClicks>
  samples(sites: string[]): Promise<Map<string, SpeedSample[]>>
  /** Ghi một lần đo rồi bỏ bớt, chỉ giữ 12 lần gần nhất của trang. */
  save(site: string, sample: SpeedSample): Promise<void>
  lastRun(): Promise<SpeedRun | null>
  saveRun(run: SpeedRun): Promise<void>
}

export interface SpeedDeps {
  now: () => number
  apiKey: string | undefined
  measure: (url: string, key: string) => Promise<SpeedResult>
  store: SpeedStore
}

const RUN = z.object({
  checkedAt: z.string(),
  measured: z.number(),
  failed: z.number(),
  left: z.number(),
  problem: z.enum(['no_key', 'quota', 'bad_key', 'no_table']).nullable(),
})
export type SpeedRun = z.infer<typeof RUN>

export const pageSpeedKey = () => process.env.PAGESPEED_API_KEY?.trim() || undefined

interface Candidate { site: string; url: string; samples: SpeedSample[]; home: boolean }

/** Trang chủ và 4 trang nhiều click nhất (bằng nhau thì theo đường dẫn), thêm các trang đang vượt ngưỡng. */
export function selectPages(pages: ScannedPage[], clicks: Map<string, number> | undefined, samples: SpeedSample[]): Candidate[] {
  const byUrl = new Map<string, SpeedSample[]>()
  for (const s of samples) {
    const list = byUrl.get(s.url)
    if (list) list.push(s); else byUrl.set(s.url, [s])
  }
  const of = (p: ScannedPage) => clicks?.get(pageKey(p.url)) ?? 0
  const ranked = [...pages].sort((a, b) => Number(b.path === '/') - Number(a.path === '/') || of(b) - of(a) || a.path.localeCompare(b.path))
  return ranked
    .map((p, i) => ({ site: p.site, url: p.url, samples: byUrl.get(p.url) ?? [], home: p.path === '/', top: i < PAGES_PER_SITE }))
    .filter(c => c.top || speedState(c.samples).over)
}

const lastTested = (c: Candidate) => c.samples.reduce((max, s) => Math.max(max, Date.parse(s.testedAt)), 0)

/** 7 ngày một lần; cần kiểm lại thì 1 ngày. Trừ hao 1 giờ để lịch đêm sau không bị lỡ vì đo trễ vài phút. */
function isDue(c: Candidate, now: number): boolean {
  const last = lastTested(c)
  if (!last) return true
  return now - last >= (speedState(c.samples).retestSoon ? DAY : 7 * DAY) - HOUR
}

/** Trang chưa đo lần nào đi trước (trang chủ trước nhất), rồi tới trang đo lâu nhất. */
const byUrgency = (a: Candidate, b: Candidate) => lastTested(a) - lastTested(b) || Number(b.home) - Number(a.home)

async function plan(store: SpeedStore, sites: string[]): Promise<Candidate[]> {
  if (!sites.length) return []
  const [pages, clicks, samples] = await Promise.all([store.pages(sites), store.clicks(sites), store.samples(sites)])
  return sites.flatMap(site => selectPages(pages.filter(p => p.site === site), clicks.get(site), samples.get(site) ?? []))
}

interface Measured { measured: number; failed: number; left: number; problem: 'quota' | 'bad_key' | null; errors: string[] }

async function measureAll(queue: Candidate[], key: string, deps: SpeedDeps, budgetMs: number, started: number): Promise<Measured> {
  const out: Measured = { measured: 0, failed: 0, left: 0, problem: null, errors: [] }
  let next = 0
  const worker = async () => {
    while (next < queue.length && !out.problem && deps.now() - started < budgetMs) {
      const { site, url } = queue[next++]
      try {
        const r = await deps.measure(url, key)
        if (r.kind !== 'sample') { out.problem = r.kind; continue }
        await deps.store.save(site, { ...r.reading, url, testedAt: new Date(deps.now()).toISOString() })
        if (r.reading.error) { out.failed++; out.errors.push(r.reading.error) } else out.measured++
      } catch (e) {
        // Một trang hỏng (ghi database lỗi...) không dừng cả đợt.
        console.error('[seo-speed]', url, e instanceof Error ? e.message : e)
        out.failed++
        out.errors.push('Không lưu được số đo')
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker))
  out.left = queue.length - out.measured - out.failed
  return out
}

/** Một lần cron gọi: chọn trang đến hạn của mọi web đang hoạt động, đo tới khi hết giờ. Lượt sau làm tiếp. */
export async function runSpeedJob(deps: SpeedDeps): Promise<SpeedRun> {
  const started = deps.now()
  const run: SpeedRun = { checkedAt: new Date(started).toISOString(), measured: 0, failed: 0, left: 0, problem: null }
  if (!(await deps.store.hasTable())) {
    run.problem = 'no_table'
  } else {
    const sites = await deps.store.activeSites()
    const queue = (await plan(deps.store, sites)).filter(c => isDue(c, started)).sort(byUrgency)
    if (!deps.apiKey) {
      run.problem = 'no_key'
      run.left = queue.length
    } else if (queue.length) {
      const { measured, failed, left, problem } = await measureAll(queue, deps.apiKey, deps, SCHEDULED_BUDGET_MS, started)
      Object.assign(run, { measured, failed, left, problem })
    } else {
      // Không trang nào đến hạn: giữ số của đợt đo trước, đừng đè bằng "đo được 0 trang".
      const previous = await deps.store.lastRun()
      if (previous && !previous.problem) return previous
    }
  }
  await deps.store.saveRun(run)
  return run
}

export type MeasureNow = { measured: number; failed: number; left: number; skipped: number; reason: string | null }

export const SPEED_PROBLEM: Record<NonNullable<SpeedRun['problem']>, string> = {
  no_key: 'Chưa có khóa PageSpeed (PAGESPEED_API_KEY) trên máy chủ',
  quota: 'Đã hết hạn mức PageSpeed, thử lại sau',
  bad_key: 'Google từ chối khóa PageSpeed, kiểm tra lại khóa',
  no_table: 'Database chưa có bảng seo_speed. Cần chạy file SQL 20261230000001_seo_speed.sql',
}

/** "Đo ngay" cho một web (đã kiểm là web đang hoạt động): mọi trang được chọn, trừ trang vừa đo dưới 1 giờ. */
export async function measureSiteNow(site: string, deps: SpeedDeps): Promise<MeasureNow> {
  const started = deps.now()
  const none = (reason: string): MeasureNow => ({ measured: 0, failed: 0, left: 0, skipped: 0, reason })
  if (!deps.apiKey) return none(SPEED_PROBLEM.no_key)
  if (!(await deps.store.hasTable())) return none(SPEED_PROBLEM.no_table)
  const selected = await plan(deps.store, [site])
  if (!selected.length) return none('Chưa có trang nào quét được. Bấm Quét trước rồi đo')
  const queue = selected.filter(c => started - lastTested(c) >= MANUAL_SKIP_MS).sort(byUrgency)
  const skipped = selected.length - queue.length
  if (!queue.length) return { ...none('Các trang đều vừa đo dưới 1 giờ trước'), skipped }
  const { measured, failed, left, problem, errors } = await measureAll(queue, deps.apiKey, deps, MANUAL_BUDGET_MS, started)
  const reason = problem ? SPEED_PROBLEM[problem] : errors[0] ?? null
  return { measured, failed, left, skipped, reason }
}

const must = <T>(label: string, r: { data: T; error: { message: string } | null }): T => {
  if (r.error) throw new Error(`${label}: ${r.error.message}`)
  return r.data
}

export function dbSpeedStore(sb: SupabaseClient): SpeedStore {
  return {
    async hasTable() {
      const { error } = await sb.from('seo_speed').select('url').limit(1)
      if (!error) return true
      if (error.code === '42P01' || error.code === 'PGRST205') return false
      throw new Error(`seo_speed: ${error.message}`)
    },
    async activeSites() {
      const rows = must('domains', await sb.from('domains').select('hostname').eq('status', 'active').order('hostname'))
      return (rows ?? []).map(d => d.hostname as string).filter(h => h !== DEMO_SITE)
    },
    async pages(sites) {
      const out: ScannedPage[] = []
      for (let from = 0; ; from += 1000) {
        const rows = must('seo_pages', await sb.from('seo_pages').select('site, url, path').in('site', sites).eq('status', 200).is('error', null)
          .order('site').order('url').range(from, from + 999)) ?? []
        out.push(...(rows as ScannedPage[]))
        if (rows.length < 1000) return out
      }
    },
    async clicks(sites) {
      // loadGoogleFacts chỉ lấy dòng nguồn gsc của đợt đồng bộ mới nhất; đọc hỏng thì chọn trang theo đường dẫn.
      const facts = await loadGoogleFacts(sb, sites.length === 1 ? sites[0] : undefined)
      return new Map([...facts].map(([site, f]) => {
        const byPage = new Map<string, number>()
        for (const q of f.queries) byPage.set(pageKey(q.page), (byPage.get(pageKey(q.page)) ?? 0) + q.clicks)
        return [site, byPage]
      }))
    },
    async samples(sites) {
      const all = await loadSpeedFacts(sb, sites.length === 1 ? sites[0] : undefined)
      // loadSpeedFacts nuốt lỗi đọc: bảng có dòng mà đọc ra rỗng thì dừng, kẻo đo lại mọi trang.
      if (!all.size) {
        const rows = must('seo_speed', await sb.from('seo_speed').select('url').in('site', sites).limit(1))
        if (rows?.length) throw new Error('Không đọc được số đo tốc độ')
      }
      return all
    },
    async save(site, s) {
      must('seo_speed', await sb.from('seo_speed').insert({
        site, url: s.url, tested_at: s.testedAt, performance: s.performance, lcp_ms: s.lcpMs, cls: s.cls,
        fcp_ms: s.fcpMs ?? null, tbt_ms: s.tbtMs ?? null, images: s.images, tips: s.tips, field: s.field, error: s.error,
      }))
      // Bỏ bớt lỗi thì chỉ ghi log: số đo đã lưu xong, lần sau dọn tiếp.
      const old = await sb.from('seo_speed').select('tested_at').eq('site', site).eq('url', s.url).order('tested_at', { ascending: false }).range(KEEP, KEEP)
      const cut = old.data?.[0]?.tested_at
      const del = cut ? await sb.from('seo_speed').delete().eq('site', site).eq('url', s.url).lte('tested_at', cut) : null
      const error = old.error ?? del?.error
      if (error) console.error('[seo-speed] dọn số đo cũ', error.message)
    },
    lastRun: () => loadSpeedRun(sb),
    async saveRun(run) {
      must('app_settings', await sb.from('app_settings').upsert({ key: SPEED_RUN_KEY, value: run }, { onConflict: 'key' }))
    },
  }
}

/** Lần đo theo lịch gần nhất, cho trang Settings; null nếu chưa chạy lần nào. */
export async function loadSpeedRun(sb: SupabaseClient): Promise<SpeedRun | null> {
  const data = must('app_settings', await sb.from('app_settings').select('value').eq('key', SPEED_RUN_KEY).maybeSingle())
  return RUN.safeParse(data?.value).data ?? null
}

export const speedDeps = (sb: SupabaseClient): SpeedDeps => ({
  now: Date.now,
  apiKey: pageSpeedKey(),
  measure: (url, key) => runPagespeed(url, key),
  store: dbSpeedStore(sb),
})
