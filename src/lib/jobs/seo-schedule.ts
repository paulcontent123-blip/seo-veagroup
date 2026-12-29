// Lịch quét SEO tự động (thay đổi 029): cài đặt, web nào đến hạn, một đợt chạy thế nào. Hàm thuần hoặc nhận phụ thuộc từ ngoài để kiểm thử.
import { z } from 'zod'

export const SCHEDULE_KEY = 'seo_scan_schedule'
export const LAST_RUN_KEY = 'seo_scan_last_run'

const HOUR = 3_600_000
/** pg_cron gọi đúng một giờ mỗi đêm nên lần quét trước luôn muộn hơn vài giây tới vài phút: trừ hao để chu kỳ 3 ngày không thành 4. */
const TOLERANCE_MS = HOUR
/** Lượt quét ghi "đang chạy" quá lâu là lượt đã chết giữa chừng, không chặn lượt mới. */
export const RUNNING_MS = 15 * 60_000
/** Không nhận thêm web sau mốc này: route có 300 giây và một web có thể mất tới gần một phút. */
export const STOP_AFTER_MS = 200_000
/** Sau mốc này chỉ quét, không tự sửa: phải còn đủ thời gian quét lại và hoàn tác. */
export const AUTO_FIX_UNTIL_MS = 120_000
const OVERDUE_MS = 48 * HOUR

export type EveryDays = 3 | 7
export interface ScanSchedule { everyDays: EveryDays; paused: boolean; /** Cho lịch tự sửa ở web đang bật Tự sửa. Mặc định tắt: chạy ban đêm, không có người nhìn. */ autoFix: boolean }
export const DEFAULT_SCHEDULE: ScanSchedule = { everyDays: 3, paused: false, autoFix: false }

export function parseSchedule(value: unknown): ScanSchedule {
  const v = (value && typeof value === 'object' ? value : {}) as Partial<Record<keyof ScanSchedule, unknown>>
  return { everyDays: v.everyDays === 7 ? 7 : 3, paused: v.paused === true, autoFix: v.autoFix === true }
}

export interface ScanRef { site: string; startedAt: string; status: string }

/** Web đến hạn, lâu chưa quét nhất đi trước. Quét hỏng không tính là đã quét nên được thử lại đêm sau; quét tay được tính. */
export function dueSites(sites: string[], scans: ScanRef[], schedule: ScanSchedule, now: number): string[] {
  if (schedule.paused) return []
  const lastOk = new Map<string, number>()
  const running = new Set<string>()
  for (const s of scans) {
    const at = Date.parse(s.startedAt)
    if (s.status === 'success') lastOk.set(s.site, Math.max(at, lastOk.get(s.site) ?? 0))
    if (s.status === 'running' && now - at < RUNNING_MS) running.add(s.site)
  }
  const last = (s: string) => lastOk.get(s) ?? 0
  return sites.filter(s => !running.has(s) && now - last(s) >= schedule.everyDays * 24 * HOUR - TOLERANCE_MS)
    .sort((a, b) => last(a) - last(b) || a.localeCompare(b))
}

export interface BatchResult {
  at: string
  due: number
  scanned: number
  failed: { site: string; error: string }[]
  /** Web đến hạn nhưng hết thời gian, để đêm sau. */
  left: number
  /** Ba số đếm lỗi: `null` là đếm thất bại, khác với 0. */
  opened: number | null
  fixed: number | null
  reopened: number | null
  autoFixed: number
  /** Web mà chặn an toàn của Tự sửa vừa kích hoạt. */
  reverted: { site: string; reason: string }[]
}
/** `checkedAt` cập nhật mỗi đêm kể cả khi không web nào đến hạn, để biết lịch còn sống; `batch` là đợt gần nhất có quét. */
export interface LastRun { checkedAt: string; batch: BatchResult | null; /** Đã lưu kết quả đợt nhưng không đọc được; `batch` null mà không có cờ này là chưa web nào đến hạn. */ broken?: true }

const num = z.number()
/** Kết quả đợt đã lưu phải đủ trường thì trang Audit mới đọc được. */
const batchSchema = z.object({
  at: z.string(), due: num, scanned: num, left: num, opened: num.nullable(), fixed: num.nullable(), reopened: num.nullable(), autoFixed: num,
  failed: z.array(z.object({ site: z.string(), error: z.string() })),
  reverted: z.array(z.object({ site: z.string(), reason: z.string() })),
})

export function parseLastRun(value: unknown): LastRun | null {
  const v = value as Partial<LastRun> | null | undefined
  if (!v || typeof v !== 'object' || typeof v.checkedAt !== 'string') return null
  const batch = batchSchema.safeParse(v.batch).data ?? null
  const broken = !batch && (v.batch !== null || v.broken === true)
  return { checkedAt: v.checkedAt, batch, ...(broken && { broken }) }
}

/** Lịch đang bật mà quá 2 ngày không chạy lần nào. Chưa từng chạy thì không coi là hỏng (có thể mới cài). */
export const isOverdue = (last: LastRun | null, schedule: ScanSchedule, now: number) =>
  !schedule.paused && last !== null && now - Date.parse(last.checkedAt) > OVERDUE_MS

export type SiteOutcome = { pages: number; fixed?: number; reverted?: boolean; note?: string } | { error: string }
export interface BatchDeps {
  scan(site: string, autoFix: boolean): Promise<SiteOutcome>
  /** Đếm lỗi mới, đã sửa, quay lại của các web từ thời điểm bắt đầu đợt. */
  tally(sites: string[], since: string): Promise<Pick<BatchResult, 'opened' | 'fixed' | 'reopened'>>
  now(): number
}

/** Quét lần lượt từng web (các web dùng chung hosting nhỏ). Một web hỏng không dừng cả đợt. */
export async function runBatch(due: string[], schedule: ScanSchedule, deps: BatchDeps): Promise<BatchResult> {
  const t0 = deps.now()
  const at = new Date(t0).toISOString()
  const ok: string[] = []
  const failed: BatchResult['failed'] = []
  const reverted: BatchResult['reverted'] = []
  let autoFixed = 0, i = 0
  for (; i < due.length; i++) {
    const elapsed = deps.now() - t0
    if (elapsed >= STOP_AFTER_MS) break
    const site = due[i]
    let out: SiteOutcome
    try { out = await deps.scan(site, schedule.autoFix && elapsed < AUTO_FIX_UNTIL_MS) } catch (e) { out = { error: e instanceof Error ? e.message : String(e) } }
    if ('error' in out) { failed.push({ site, error: out.error.slice(0, 200) }); continue }
    ok.push(site)
    autoFixed += out.fixed ?? 0
    if (out.reverted) reverted.push({ site, reason: out.note ?? '' })
  }
  const counts = ok.length ? await deps.tally(ok, at) : { opened: 0, fixed: 0, reopened: 0 }
  return { at, due: due.length, scanned: ok.length, failed, left: due.length - i, ...counts, autoFixed, reverted }
}
