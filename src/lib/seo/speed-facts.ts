// Số đo tốc độ PageSpeed của từng trang (thay đổi 035). Hàm thuần: không đọc database hay đồng hồ.
import type { AuditPage } from './google-facts'

export const LCP_OK_MS = 2500
export const LCP_SLOW_MS = 4000
export const CLS_OK = 0.1
export const CLS_BAD = 0.25
export const IMAGE_HEAVY_BYTES = 102400
/** Hai lần đo phải cách nhau từng này mới xác nhận được nhau: đo sát nhau Google có thể trả lại kết quả lưu sẵn. */
export const CONFIRM_GAP_MS = 12 * 3_600_000

export interface SpeedImage { url: string; bytes: number }
export interface SpeedTip { id: string; title: string }
/** Số của người dùng thật (nếu Google có). Chỉ để hiển thị, luật không dùng. */
export interface SpeedField { lcpMs: number | null; cls: number | null }

export interface SpeedSample {
  url: string
  testedAt: string
  performance: number | null
  lcpMs: number | null
  cls: number | null
  /** Chỉ để xem, luật không dùng (035, mục 4.6). Lần đo cũ không có hai số này. */
  fcpMs?: number | null
  tbtMs?: number | null
  /** null: không đọc được danh sách ảnh (khác với [] là không có ảnh nào). */
  images: SpeedImage[] | null
  tips: SpeedTip[]
  field: SpeedField | null
  /** Khác null: lần đo hỏng, không tính là số đo. */
  error: string | null
}

export const SPEED_CODES: ReadonlySet<string> = new Set(['speed_lcp', 'speed_cls', 'image_heavy'])

type Metric = 'lcpMs' | 'cls'
const LIMITS = { lcpMs: { ok: LCP_OK_MS, bad: LCP_SLOW_MS }, cls: { ok: CLS_OK, bad: CLS_BAD } }
const METRIC_OF: Record<string, Metric> = { speed_lcp: 'lcpMs', speed_cls: 'cls' }

const time = (s: SpeedSample) => Date.parse(s.testedAt)
const newestFirst = (samples: SpeedSample[]) => [...samples].sort((a, b) => time(b) - time(a))
/** Các lần đo thành công có số cần xét, mới nhất đứng trước. */
const usable = (samples: SpeedSample[], has: (s: SpeedSample) => boolean) => newestFirst(samples.filter(s => !s.error && has(s)))
const withMetric = (samples: SpeedSample[], m: Metric) => usable(samples, s => s[m] !== null)
const withImages = (samples: SpeedSample[]) => usable(samples, s => s.images !== null)
const over = (s: SpeedSample, m: Metric) => s[m]! > LIMITS[m].ok

/** Lần mới nhất và lần gần nhất cũ hơn nó ít nhất 12 giờ. `list` đã xếp mới nhất đứng trước. */
function pairOf(list: SpeedSample[]): [SpeedSample, SpeedSample] | null {
  const latest = list[0]
  const older = latest && list.find(s => time(latest) - time(s) >= CONFIRM_GAP_MS)
  return older ? [latest, older] : null
}

/** Hai lần đo để so của một chỉ số; null nếu chưa đủ. */
export const comparePair = (samples: SpeedSample[], metric: Metric) => pairOf(withMetric(samples, metric))

export const heavyImages = (images: SpeedImage[]) => images.filter(i => i.bytes > IMAGE_HEAVY_BYTES).sort((a, b) => b.bytes - a.bytes)

/** Gắn số đo vào trang (sửa tại chỗ), mới nhất đứng trước. */
export function attachSpeed(pages: AuditPage[], samples: SpeedSample[] | undefined): void {
  if (!samples) return
  const byUrl = new Map<string, SpeedSample[]>()
  for (const s of newestFirst(samples)) {
    const list = byUrl.get(s.url)
    if (list) list.push(s); else byUrl.set(s.url, [s])
  }
  for (const p of pages) p.speed = byUrl.get(p.url) ?? []
}

export interface SpeedState {
  /** Còn đang vượt ngưỡng (kể cả đang chờ lần đo thứ hai để xác nhận đã hết): phải đo tiếp. */
  over: boolean
  /** Lần đo gần nhất vượt ngưỡng nhưng chưa có lần thứ hai xác nhận. */
  unconfirmed: boolean
  /** Lần gần nhất đã đạt nhưng lần để so còn vượt. */
  mixed: boolean
  lastFailed: boolean
  /** Đo lại sau 1 ngày thay vì 7 ngày. */
  retestSoon: boolean
}

/** Xét một trang để chọn ngày đo lại (samples của đúng một địa chỉ). */
export function speedState(samples: SpeedSample[]): SpeedState {
  const images = withImages(samples)[0]?.images
  const state = { over: !!images && heavyImages(images).length > 0, unconfirmed: false, mixed: false, lastFailed: !!newestFirst(samples)[0]?.error }
  for (const m of ['lcpMs', 'cls'] as const) {
    const list = withMetric(samples, m)
    if (!list.length) continue
    const pair = pairOf(list)
    // Chưa đủ hai lần cách 12 giờ thì xét mọi lần đang có.
    const exceeded = (pair ?? list).some(s => over(s, m))
    if (exceeded) state.over = true
    if (over(list[0], m)) { if (!pair || !over(pair[1], m)) state.unconfirmed = true }
    else if (exceeded) state.mixed = true
  }
  return { ...state, retestSoon: state.unconfirmed || state.mixed || state.lastFailed }
}

const decimal = (n: number, digits: number) => n.toFixed(digits).replace('.', ',')
const seconds = (ms: number) => `${decimal(ms / 1000, 1)} giây`

const decode = (s: string) => { try { return decodeURIComponent(s) } catch { return s } }
/** Tên file của ảnh; ảnh qua bộ tối ưu của Next lấy tên file gốc. */
export function imageName(url: string): string {
  if (url.startsWith('data:')) return 'ảnh nhúng trong trang'
  try {
    let u = new URL(url)
    const original = u.pathname.endsWith('/_next/image') ? u.searchParams.get('url') : null
    if (original) u = new URL(original, u)
    return decode(u.pathname.split('/').filter(Boolean).pop() ?? u.hostname).slice(0, 80)
  } catch { return url.slice(0, 80) }
}

export interface SpeedFinding {
  code: 'speed_lcp' | 'speed_cls' | 'image_heavy'
  severity: 'high' | 'medium' | 'low'
  message: string
  current: string
}

/** Lỗi tốc độ của một trang. LCP, CLS chỉ báo khi cả hai lần để so cùng vượt; mức lấy theo lần nhẹ hơn. */
export function speedFindings(samples: SpeedSample[]): SpeedFinding[] {
  const out: SpeedFinding[] = []
  const rules = [
    { code: 'speed_lcp', m: 'lcpMs', show: seconds, what: 'nội dung chính hiện sau', limit: `${decimal(LCP_OK_MS / 1000, 1)} giây` },
    { code: 'speed_cls', m: 'cls', show: (v: number) => decimal(v, 2), what: 'độ nhảy bố cục (CLS)', limit: decimal(CLS_OK, 1) },
  ] as const
  for (const r of rules) {
    const pair = comparePair(samples, r.m)
    if (!pair || !pair.every(s => over(s, r.m))) continue
    const [latest, older] = pair.map(s => s[r.m]!)
    out.push({
      code: r.code, severity: Math.min(latest, older) > LIMITS[r.m].bad ? 'high' : 'medium',
      message: `Số đo thử: ${r.what} ${r.show(latest)}, lần đo trước ${r.show(older)} (nên tối đa ${r.limit})`,
      current: r.show(latest),
    })
  }
  const heavy = heavyImages(withImages(samples)[0]?.images ?? [])
  if (heavy.length) {
    // Làm tròn lên để ảnh vừa quá 100 KB không hiện thành "100 KB".
    const list = heavy.slice(0, 5).map(i => `${imageName(i.url)} (${Math.ceil(i.bytes / 1024)} KB)`).join(', ')
    const more = heavy.length > 5 ? ` và ${heavy.length - 5} ảnh khác` : ''
    out.push({ code: 'image_heavy', severity: 'low', message: `Số đo thử: ${heavy.length} ảnh trên 100 KB: ${list}${more}`, current: list })
  }
  return out
}

/**
 * Lỗi tốc độ đã biến mất có đủ căn cứ để tính "đã sửa" không. Đo lỗi, thiếu số hay không có số mới thì không.
 * LCP, CLS cần hai lần cách nhau ít nhất 12 giờ cùng đạt; ảnh nặng cần một lần đo mới.
 */
export function speedObserved(pages: AuditPage[]): (code: string, url: string, lastSeen: string) => boolean {
  const byUrl = new Map(pages.map(p => [p.url, p]))
  return (code, url, lastSeen) => {
    const p = byUrl.get(url)
    if (!p?.speed || p.error || p.status === null || p.status >= 400) return false
    const newer = (s: SpeedSample) => time(s) > Date.parse(lastSeen)
    if (code === 'image_heavy') {
      const latest = withImages(p.speed)[0]
      return !!latest && newer(latest) && !heavyImages(latest.images!).length
    }
    const m = METRIC_OF[code]
    const pair = m ? comparePair(p.speed, m) : null
    return !!pair && newer(pair[0]) && !pair.some(s => over(s, m))
  }
}
