import { describe, expect, it, vi } from 'vitest'
import { parsePagespeed, runPagespeed } from '../google/pagespeed'

const image = (url: string, transferSize: number) => ({ url, resourceType: 'Image', transferSize })
const body = (audits: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => ({
  lighthouseResult: {
    categories: { performance: { score: 0.57 } },
    audits: {
      'largest-contentful-paint': { title: 'LCP', score: 0.2, numericValue: 4712.6 },
      'cumulative-layout-shift': { title: 'CLS', score: 0.5, numericValue: 0.12345 },
      'network-requests': {
        title: 'Yêu cầu mạng', score: 1,
        details: { items: [image('https://a.vn/dung.png', 102400), image('https://a.vn/to.png', 102401), { url: 'https://a.vn/x.js', resourceType: 'Script', transferSize: 900000 }] },
      },
      ...audits,
    },
  },
  ...extra,
})
const reply = (status: number, value: unknown) => vi.fn(async () => new Response(JSON.stringify(value), { status })) as unknown as typeof fetch

describe('đọc kết quả PageSpeed', () => {
  it('rút điểm, LCP, CLS và ảnh trên 100 KB (đúng 100 KB thì không tính)', () => {
    expect(parsePagespeed(body())).toEqual({
      performance: 57, lcpMs: 4713, cls: 0.123, fcpMs: null, tbtMs: null, images: [{ url: 'https://a.vn/to.png', bytes: 102401 }], tips: [], field: null, error: null,
    })
  })

  it('rút FCP, TBT theo mili giây; 0 là số thật, thiếu hay sai dạng là null', () => {
    const audit = (numericValue?: unknown) => ({ title: 'T', score: 1, numericValue })
    expect(parsePagespeed(body({ 'first-contentful-paint': audit(1834.5), 'total-blocking-time': audit(0) }))).toMatchObject({ fcpMs: 1835, tbtMs: 0, error: null })
    expect(parsePagespeed(body({ 'first-contentful-paint': audit(), 'total-blocking-time': audit('x') }))).toMatchObject({ fcpMs: null, tbtMs: null, lcpMs: 4713, error: null })
  })

  it('không đọc được danh sách ảnh thì images là null, không có ảnh nặng thì []', () => {
    expect(parsePagespeed(body({ 'network-requests': undefined })).images).toBeNull()
    expect(parsePagespeed(body({ 'network-requests': { details: { items: [] } } })).images).toEqual([])
  })

  it('3 gợi ý: audit chưa đạt, ưu tiên insight/unused rồi theo mức tiết kiệm LCP', () => {
    const tip = (score: number | null, LCP?: number, scoreDisplayMode = 'metricSavings') => ({ title: 'T', score, scoreDisplayMode, metricSavings: LCP === undefined ? undefined : { LCP } })
    const r = parsePagespeed(body({
      'server-response-time': tip(0, 9000), 'lcp-discovery-insight': tip(0, 100), 'unused-javascript': tip(0.5, 800),
      'image-delivery-insight': tip(0.5, 500), 'cache-insight': tip(0.9, 5000), 'x-insight': tip(0, 7000, 'informative'), 'y-insight': tip(null, 7000),
    }))
    expect(r.tips.map(t => t.id)).toEqual(['unused-javascript', 'image-delivery-insight', 'lcp-discovery-insight'])
  })

  it('số người dùng thật: CLS chia 100; số gộp cả web thì bỏ', () => {
    const field = { metrics: { LARGEST_CONTENTFUL_PAINT_MS: { percentile: 2100 }, CUMULATIVE_LAYOUT_SHIFT_SCORE: { percentile: 15 } } }
    expect(parsePagespeed(body({}, { loadingExperience: field })).field).toEqual({ lcpMs: 2100, cls: 0.15 })
    expect(parsePagespeed(body({}, { loadingExperience: { ...field, origin_fallback: true } })).field).toBeNull()
    expect(parsePagespeed(body({}, { loadingExperience: { id: 'x' } })).field).toBeNull()
  })

  it('runtimeError, thiếu số, sai dạng đều là đo lỗi', () => {
    const broken = body()
    Object.assign(broken.lighthouseResult, { runtimeError: { code: 'NO_FCP', message: 'Trang không vẽ gì' } })
    expect(parsePagespeed(broken)).toMatchObject({ error: expect.stringContaining('Trang không vẽ gì'), lcpMs: null, images: null })
    expect(parsePagespeed(body({ 'largest-contentful-paint': {}, 'cumulative-layout-shift': {} })).error).toBe('Google không trả số đo')
    expect(parsePagespeed({}).error).toBeTruthy()
  })
})

describe('gọi PageSpeed', () => {
  it('khóa đi trong header, không nằm trong địa chỉ', async () => {
    const fetchImpl = reply(200, body())
    expect((await runPagespeed('https://a.vn/', 'KHOA-BI-MAT', fetchImpl)).kind).toBe('sample')
    const [url, init] = vi.mocked(fetchImpl).mock.calls[0]
    expect(String(url)).not.toContain('KHOA-BI-MAT')
    expect(Object.fromEntries(new URL(String(url)).searchParams)).toEqual({ url: 'https://a.vn/', strategy: 'mobile', category: 'performance', locale: 'vi' })
    expect(init?.headers).toEqual({ 'x-goog-api-key': 'KHOA-BI-MAT' })
  })

  it('phân biệt hết hạn mức, khóa sai và lỗi của trang', async () => {
    const error = (message: string) => ({ error: { message } })
    const run = (status: number, message: string) => runPagespeed('https://a.vn/', 'K123', reply(status, error(message)))
    expect(await run(429, 'Quota exceeded')).toEqual({ kind: 'quota' })
    expect(await run(400, 'API key not valid.')).toEqual({ kind: 'bad_key' })
    expect(await run(403, 'API has not been used in project')).toEqual({ kind: 'bad_key' })
    expect(await run(400, 'Lighthouse returned error: ERRORED_DOCUMENT_REQUEST.')).toMatchObject({ kind: 'sample', reading: { error: expect.stringContaining('400') } })
    const server = await run(500, 'hỏng K123')
    expect(server).toMatchObject({ kind: 'sample', reading: { error: 'PageSpeed trả mã 500: hỏng ***' } })
  })

  it('mất mạng là lỗi của trang, không ném ra ngoài', async () => {
    const fetchImpl = vi.fn(async () => { throw new Error('ECONNRESET') }) as unknown as typeof fetch
    expect(await runPagespeed('https://a.vn/', 'k', fetchImpl)).toMatchObject({ kind: 'sample', reading: { error: 'Không gọi được PageSpeed' } })
  })
})
