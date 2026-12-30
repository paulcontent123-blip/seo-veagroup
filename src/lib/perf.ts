// Đo thời gian để tìm chỗ chậm trên Vercel (spec 026, mục 4.1). Chỉ chạy khi PERF_LOG=1; tắt thì mọi hàm chỉ gọi thẳng hàm gốc.
// Chỉ ghi TÊN CỐ ĐỊNH, số mili giây và số dòng đọc được vào console (Runtime Logs của Vercel). Không ghi tham số, email, khóa hay dữ liệu.
// Không import gì của máy chủ: dùng được cả ở middleware (Edge).

const on = () => process.env.PERF_LOG === '1'
const loadedAt = Date.now()
/** Dòng dưới ngưỡng này bị bỏ để log gọn (lần đọc trúng bộ nhớ đệm trong request thường là 0 ms). */
export const MIN_LOG_MS = 2

const SAFE = /[^A-Za-z0-9._:-]/g
const label = (name: string) => name.replace(SAFE, '_').slice(0, 60)
const now = () => performance.now()

function emit(name: string, started: number) {
  const ms = Math.round(now() - started)
  if (ms >= MIN_LOG_MS) console.log(`[perf] ${label(name)} ${ms}ms`)
}

/** Đo một việc bất đồng bộ. Lỗi được ném lại nguyên vẹn. */
export function timed<T>(name: string, fn: () => Promise<T>): Promise<T> {
  if (!on()) return fn()
  const t = now()
  return fn().then(v => { emit(name, t); return v }, e => { emit(name, t); throw e })
}

/**
 * Đo một lượt đọc database kèm số dòng: "[perf] tên 12ms 345rows". Luôn ghi, kể cả dưới MIN_LOG_MS, để không mất số dòng.
 * Lỗi (ném ra, hoặc `count` trả undefined) thì chỉ ghi thời gian, không ghi số dòng; lỗi được ném lại nguyên vẹn.
 */
export function timedRows<T>(name: string, fn: () => Promise<T>, count: (result: T) => number | undefined): Promise<T> {
  if (!on()) return fn()
  const t = now()
  const write = (rows?: number) => console.log(`[perf] ${label(name)} ${Math.round(now() - t)}ms${rows === undefined ? '' : ` ${rows}rows`}`)
  return fn().then(v => { write(count(v)); return v }, e => { write(); throw e })
}

/** Bọc một hàm trang/layout để đo tổng thời gian chạy. */
export function perfPage<A extends unknown[], R>(name: string, page: (...args: A) => Promise<R>): (...args: A) => Promise<R> {
  return (...args) => (on() ? timed(`page.${name}`, () => page(...args)) : page(...args))
}

/**
 * Bọc mọi hàm của một đối tượng (repo) để đo từng lần gọi. Giá trị không phải hàm giữ nguyên.
 * Tắt thì trả lại chính đối tượng, không bọc gì.
 */
export function instrument<T extends object>(obj: T, prefix: string): T {
  if (!on()) return obj
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(obj)) {
    if (typeof value !== 'function') { out[key] = value; continue }
    out[key] = (...args: unknown[]) => {
      const t = now()
      const r = (value as (...a: unknown[]) => unknown).apply(obj, args)
      if (r && typeof (r as Promise<unknown>).then === 'function') {
        return (r as Promise<unknown>).then(v => { emit(`${prefix}.${key}`, t); return v }, e => { emit(`${prefix}.${key}`, t); throw e })
      }
      return r
    }
  }
  return out as T
}

/**
 * Ghi tuổi của tiến trình (ms từ lúc nạp mã). Số nhỏ = hàm vừa khởi động nguội; số lớn = hàm đã ấm.
 * Dùng để phân biệt lag lúc nguội và lag khi đang dùng liên tục.
 */
export function logInstanceAge() {
  if (on()) console.log(`[perf] instance.age ${Date.now() - loadedAt}ms`)
}
