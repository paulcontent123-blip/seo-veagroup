// Gọi Google PageSpeed Insights (thay đổi 035), chỉ di động. Khóa đi trong header, không bao giờ nằm trong địa chỉ hay log.
import { z } from 'zod'
import { heavyImages, type SpeedImage, type SpeedSample, type SpeedTip } from '../seo/speed-facts'

const ENDPOINT = 'https://www.googleapis.com/pagespeedonline/v5/runPagespeed'
export const PAGESPEED_TIMEOUT_MS = 60_000

/** Một lần đo đọc được (hoặc hỏng riêng trang đó, khi `error` khác null). */
export type SpeedReading = Omit<SpeedSample, 'url' | 'testedAt'>
/** `quota`, `bad_key` là lỗi của cả đợt, không phải của trang nên không ghi thành dòng đo. */
export type SpeedResult = { kind: 'sample'; reading: SpeedReading } | { kind: 'quota' } | { kind: 'bad_key' }

export const failedReading = (error: string): SpeedReading => ({
  performance: null, lcpMs: null, cls: null, fcpMs: null, tbtMs: null, images: null, tips: [], field: null, error: error.slice(0, 300),
})
const failed = (error: string): SpeedResult => ({ kind: 'sample', reading: failedReading(error) })

const RESPONSE = z.object({
  loadingExperience: z.unknown().optional(),
  lighthouseResult: z.object({
    runtimeError: z.object({ code: z.string().optional(), message: z.string().optional() }).optional(),
    categories: z.unknown().optional(),
    audits: z.record(z.string(), z.unknown()),
  }),
})
const CATEGORY = z.object({ performance: z.object({ score: z.number().min(0).max(1) }) })
const NUMERIC = z.object({ numericValue: z.number().nonnegative() })
const REQUESTS = z.object({ details: z.object({ items: z.array(z.unknown()) }) })
const IMAGE = z.object({ url: z.string(), resourceType: z.literal('Image'), transferSize: z.number() })
const TIP = z.object({
  title: z.string().min(1),
  score: z.number(),
  scoreDisplayMode: z.string().optional(),
  metricSavings: z.object({ LCP: z.number().optional() }).optional(),
})
const METRIC = z.object({ percentile: z.number().nonnegative() })
const FIELD = z.object({
  origin_fallback: z.boolean().optional(),
  metrics: z.object({ LARGEST_CONTENTFUL_PAINT_MS: z.unknown(), CUMULATIVE_LAYOUT_SHIFT_SCORE: z.unknown() }),
})
const ERROR = z.object({ error: z.object({ message: z.string() }) })

/** Các audit là chính chỉ số đo, không phải việc nên làm. */
const METRIC_AUDITS = new Set([
  'first-contentful-paint', 'largest-contentful-paint', 'speed-index', 'total-blocking-time', 'cumulative-layout-shift', 'interactive', 'max-potential-fid',
])
const preferred = (id: string) => id.endsWith('-insight') || id.startsWith('unused-')

function tipsOf(audits: Record<string, unknown>): SpeedTip[] {
  return Object.entries(audits)
    .flatMap(([id, raw]) => {
      const a = TIP.safeParse(raw).data
      // Từ 0,9 trở lên Lighthouse coi là đạt; loại thông tin, thủ công không phải việc cần sửa.
      if (!a || METRIC_AUDITS.has(id) || a.score >= 0.9 || ['informative', 'manual', 'notApplicable'].includes(a.scoreDisplayMode ?? '')) return []
      return [{ id, title: a.title.slice(0, 200), saving: a.metricSavings?.LCP ?? 0 }]
    })
    .sort((a, b) => Number(preferred(b.id)) - Number(preferred(a.id)) || b.saving - a.saving)
    .slice(0, 3)
    .map(({ id, title }) => ({ id, title }))
}

/** null: không đọc được danh sách ảnh. Chỉ giữ ảnh vượt ngưỡng. */
function imagesOf(audit: unknown): SpeedImage[] | null {
  const items = REQUESTS.safeParse(audit).data?.details.items
  if (!items) return null
  return heavyImages(items.flatMap(raw => {
    const i = IMAGE.safeParse(raw).data
    return i ? [{ url: i.url.slice(0, 2000), bytes: i.transferSize }] : []
  }))
}

/** Số người dùng thật của đúng trang này. Số gộp cả web (origin_fallback) không tính là số của trang. */
function fieldOf(raw: unknown): SpeedReading['field'] {
  const f = FIELD.safeParse(raw).data
  if (!f || f.origin_fallback) return null
  const lcp = METRIC.safeParse(f.metrics.LARGEST_CONTENTFUL_PAINT_MS).data?.percentile
  const cls = METRIC.safeParse(f.metrics.CUMULATIVE_LAYOUT_SHIFT_SCORE).data?.percentile
  if (lcp === undefined && cls === undefined) return null
  // Google trả CLS của người dùng thật nhân 100.
  return { lcpMs: lcp === undefined ? null : Math.round(lcp), cls: cls === undefined ? null : cls / 100 }
}

export function parsePagespeed(body: unknown): SpeedReading {
  const parsed = RESPONSE.safeParse(body)
  if (!parsed.success) return failedReading('Google trả kết quả không đúng dạng')
  const { lighthouseResult: lh, loadingExperience } = parsed.data
  const code = lh.runtimeError?.code
  if (lh.runtimeError && code !== 'NO_ERROR') return failedReading(`Google không đo được trang: ${lh.runtimeError.message ?? code ?? 'lỗi không rõ'}`)
  const lcp = NUMERIC.safeParse(lh.audits['largest-contentful-paint']).data?.numericValue
  const cls = NUMERIC.safeParse(lh.audits['cumulative-layout-shift']).data?.numericValue
  if (lcp === undefined && cls === undefined) return failedReading('Google không trả số đo')
  const score = CATEGORY.safeParse(lh.categories).data?.performance.score
  const fcp = NUMERIC.safeParse(lh.audits['first-contentful-paint']).data?.numericValue
  const tbt = NUMERIC.safeParse(lh.audits['total-blocking-time']).data?.numericValue
  return {
    performance: score === undefined ? null : Math.round(score * 100),
    lcpMs: lcp === undefined ? null : Math.round(lcp),
    cls: cls === undefined ? null : Math.round(cls * 1000) / 1000,
    fcpMs: fcp === undefined ? null : Math.round(fcp),
    tbtMs: tbt === undefined ? null : Math.round(tbt),
    images: imagesOf(lh.audits['network-requests']),
    tips: tipsOf(lh.audits),
    field: fieldOf(loadingExperience),
    error: null,
  }
}

/** Đo một trang. Không ném lỗi: mọi trục trặc trả về dưới dạng kết quả. */
export async function runPagespeed(url: string, key: string, fetchImpl: typeof fetch = fetch, timeoutMs = PAGESPEED_TIMEOUT_MS): Promise<SpeedResult> {
  const query = new URLSearchParams({ url, strategy: 'mobile', category: 'performance', locale: 'vi' })
  try {
    const res = await fetchImpl(`${ENDPOINT}?${query}`, {
      headers: { 'x-goog-api-key': key }, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(timeoutMs),
    })
    if (res.status === 429) return { kind: 'quota' }
    const body: unknown = await res.json().catch(() => null)
    if (res.ok) return { kind: 'sample', reading: parsePagespeed(body) }
    const message = (ERROR.safeParse(body).data?.error.message ?? '').split(key).join('***')
    // Google cũng trả 400 khi chính trang đó không tải được: đó không phải lỗi khóa, không được dừng cả đợt.
    if ((res.status === 400 || res.status === 403) && !/lighthouse returned error/i.test(message)) return { kind: 'bad_key' }
    return failed(`PageSpeed trả mã ${res.status}${message ? `: ${message}` : ''}`)
  } catch (e) {
    const timedOut = e instanceof Error && e.name === 'TimeoutError'
    return failed(timedOut ? `Quá ${Math.round(timeoutMs / 1000)} giây chưa đo xong` : 'Không gọi được PageSpeed')
  }
}
