// Tự sửa cho web thật (thay đổi 028): quyết định chọn lỗi nào sửa, giới hạn mỗi lượt, chặn an toàn, và luồng một lượt chạy.
// Mọi thứ chạm DB, mạng đều đi qua `AutoDeps` và `AutoStore` được truyền vào, nên kiểm thử được mà không cần web thật.
import { autoFixes, type AutoFix, type OverrideHistory } from './auto'
import { pathAllowed } from './fixes'
import type { Issue } from './rules'

export const DEMO = 'demo'
/** Tối đa số trang tự sửa mỗi lượt (đã duyệt); phần còn lại để lượt sau. */
export const AUTO_RUN_CAP = 25
/** Quá chừng này sau lần quét đầu thì không sửa trong lượt này: còn phải báo web làm mới, quét lại và có thể hoàn tác. */
export const AUTO_TIME_LIMIT_MS = 25_000

/** Khóa cài đặt Tự sửa của một web. Site mẫu giữ khóa cũ từ thay đổi 011. */
export const autoKeyFor = (site: string) => (site === DEMO ? 'seo_auto_fix_demo' : `seo_auto_fix:${site}`)

export interface LastRun {
  at: string
  fixed: number
  /** Số trang còn lại chưa sửa vì vượt giới hạn mỗi lượt. */
  remaining?: number
  /** Lý do không sửa gì trong lượt này (web chưa cài gói, hết thời gian...). */
  skipped?: string
  /** Chặn an toàn đã kích hoạt: đợt vừa sửa đã được hoàn tác và Tự sửa bị tắt. */
  reverted?: boolean
  reason?: string
  paths?: string[]
  /** Số trang web chưa nhận lệnh làm mới (web tự cập nhật sau tối đa 1 giờ). */
  notRefreshed?: number
}
export interface AutoSetting { enabledAt: string | null; lastRun: LastRun | null }

export function parseAutoSetting(value: unknown): AutoSetting {
  const v = (value ?? {}) as { enabledAt?: unknown; lastRun?: unknown }
  return {
    enabledAt: typeof v.enabledAt === 'string' ? v.enabledAt : null,
    lastRun: v.lastRun && typeof v.lastRun === 'object' ? (v.lastRun as LastRun) : null,
  }
}

export function capAutoFixes(fixes: AutoFix[], cap = AUTO_RUN_CAP): { take: AutoFix[]; remaining: number } {
  return { take: fixes.slice(0, cap), remaining: Math.max(0, fixes.length - cap) }
}

/** Lỗi nặng mà việc sửa canonical hoặc thẻ chia sẻ không bao giờ được gây ra: dấu hiệu trang dựng hỏng. */
export const REGRESSION_CODES: ReadonlySet<string> = new Set(['http_error', 'server_error', 'noindex', 'title_missing'])

export interface Regression { regressed: boolean; reason: string; paths: string[] }

/** So lỗi trước và sau khi sửa, chỉ xét các trang vừa sửa: có lỗi nặng MỚI thì chặn. Lỗi đã có từ trước không tính. */
export function detectRegression(before: Pick<Issue, 'code' | 'path'>[], after: Pick<Issue, 'code' | 'path'>[], touched: string[]): Regression {
  const had = new Set(before.map(i => `${i.code}|${i.path}`))
  const touchedSet = new Set(touched)
  const bad = after.filter(i => REGRESSION_CODES.has(i.code) && touchedSet.has(i.path) && !had.has(`${i.code}|${i.path}`))
  const paths = [...new Set(bad.map(i => i.path))]
  if (!bad.length) return { regressed: false, reason: '', paths: [] }
  const codes = [...new Set(bad.map(i => i.code))].join(', ')
  return { regressed: true, reason: `Sau khi sửa, ${paths.length} trang vừa sửa có lỗi mới (${codes})`, paths }
}

/** Xem trước: nếu bật bây giờ thì lần quét tới sẽ sửa gì. Không ghi gì. */
export function previewAutoFixes(site: string, issues: Pick<Issue, 'code' | 'path'>[], applied: { path: string; field: string }[], nowIso: string) {
  const history: OverrideHistory[] = applied.map(a => ({ path: a.path, field: a.field, status: 'applied', reverted_at: null }))
  const all = autoFixes(issues, history, nowIso).filter(f => pathAllowed(site, f.path))
  const { take, remaining } = capAutoFixes(all)
  return { total: all.length, thisRun: take.length, remaining, canonical: all.filter(f => f.field === 'canonical').length, share: all.filter(f => f.field === 'share').length }
}

export interface AutoStore {
  getSetting(site: string): Promise<AutoSetting>
  saveSetting(site: string, s: AutoSetting): Promise<void>
  history(site: string): Promise<OverrideHistory[]>
  /** Ghi các bản sửa của một đợt; trả id và đường dẫn đã ghi. */
  insertFixes(site: string, fixes: AutoFix[], batchId: string): Promise<{ id: string; path: string }[] | { error: string }>
  revert(ids: string[]): Promise<void>
  audit(action: string, entityId: string, diff: Record<string, unknown>): Promise<void>
}
export interface AutoDeps {
  scan(site: string): Promise<{ pages: number } | { error: string }>
  /** Lỗi hiện tại tính từ các trang đã lưu của lần quét gần nhất. */
  issues(site: string): Promise<Issue[]>
  /** Web đã cài gói chưa: true, false, hoặc null nếu không kết nối được. */
  installed(site: string): Promise<boolean | null>
  /** Báo web làm mới các trang, trả số trang chưa làm mới được. */
  push(site: string, paths: string[]): Promise<number>
  now(): number
}

export type AutoCycleResult = { pages: number; fixed: number; reverted?: boolean; note?: string } | { error: string }

/**
 * Một lượt: quét, nếu Tự sửa đang bật thì sửa tối đa AUTO_RUN_CAP trang, quét lại, kiểm an toàn.
 * Web thật chỉ được sửa khi đã cài gói. Kiểm an toàn thất bại thì hoàn tác cả đợt và tắt Tự sửa của web đó.
 */
export async function runAutoCycle(site: string, deps: AutoDeps, store: AutoStore): Promise<AutoCycleResult> {
  const t0 = deps.now()
  const first = await deps.scan(site)
  if ('error' in first) return first
  const setting = await store.getSetting(site)
  if (!setting.enabledAt) return { pages: first.pages, fixed: 0 }

  const record = (run: Omit<LastRun, 'at'>, extra: Partial<AutoSetting> = {}) =>
    store.saveSetting(site, { ...setting, ...extra, lastRun: { at: new Date(deps.now()).toISOString(), ...run } })
  const skip = async (why: string): Promise<AutoCycleResult> => { await record({ fixed: 0, skipped: why }); return { pages: first.pages, fixed: 0, note: why } }

  if (site !== DEMO) {
    const inst = await deps.installed(site)
    if (inst !== true) return skip(inst === null ? 'Không kết nối được tới web để kiểm gói nhận sửa đổi' : 'Web chưa cài gói nhận sửa đổi (không thấy header x-seo-crm)')
    if (deps.now() - t0 > AUTO_TIME_LIMIT_MS) return skip('Lần quét mất quá nhiều thời gian nên không tự sửa trong lượt này, bấm Quét lại để thử lại')
  }

  const [before, history] = await Promise.all([deps.issues(site), store.history(site)])
  const { take, remaining } = capAutoFixes(autoFixes(before, history, setting.enabledAt).filter(f => pathAllowed(site, f.path)))
  if (!take.length) { await record({ fixed: 0, remaining: 0 }); return { pages: first.pages, fixed: 0 } }

  const batchId = crypto.randomUUID()
  const ins = await store.insertFixes(site, take, batchId)
  if ('error' in ins) return { error: ins.error }
  const ids = ins.map(r => r.id)
  const paths = [...new Set(ins.map(r => r.path))]
  await store.audit('seo.auto_batch', batchId, { site, count: ins.length, paths, ids })
  const notRefreshed = site === DEMO ? 0 : await deps.push(site, paths)

  const again = await deps.scan(site)
  const check: Regression = 'error' in again
    ? { regressed: true, reason: `Quét lại sau khi sửa thất bại: ${again.error}`, paths }
    : detectRegression(before, await deps.issues(site), paths)

  if (check.regressed) {
    await store.revert(ids)
    if (site !== DEMO) await deps.push(site, paths)
    await store.audit('seo.auto_revert', batchId, { site, reason: check.reason, paths: check.paths, count: ids.length })
    await record({ fixed: 0, reverted: true, reason: check.reason, paths: check.paths }, { enabledAt: null })
    const last = await deps.scan(site).catch(() => null)   // quét lại để trạng thái khớp với web sau khi hoàn tác; lỗi ở đây không đổi kết luận
    return { pages: last && !('error' in last) ? last.pages : first.pages, fixed: 0, reverted: true, note: check.reason }
  }

  await record({ fixed: ids.length, remaining, paths, ...(notRefreshed ? { notRefreshed } : {}) })
  return { pages: 'error' in again ? first.pages : again.pages, fixed: ids.length, ...(notRefreshed ? { note: `${notRefreshed} trang web chưa làm mới được, web sẽ tự cập nhật trong tối đa 1 giờ` } : {}) }
}
