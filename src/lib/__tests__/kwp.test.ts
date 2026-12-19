import { describe, expect, it, vi } from 'vitest'
import { classify, ERROR_TEXT, kwpIdeas, kwpUsage, kwpVolume, parseUsage } from '../kwp/client'
import { dailyAllowance, estimateCredits } from '../kwp/cost'
import { cacheKey, parseKeywords, parseTargetSite, runExclusive, seedLabel, validateInput } from '../kwp/guard'
import { normalizeRows } from '../kwp/normalize'
import { runResearch, type KwpStore } from '../kwp/service'
import { KwpError, type KwpRow } from '../kwp/types'
import { toCsv } from '../settings/csv'

const KEY = 'kwp_live_SECRET_KEY_123'
const resp = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers })
const okBody = (keywords: unknown[], usage: unknown = { plan: 'starter', units: 2, used: 12, limit: 10000, remaining: 9988 }) => ({ ok: true, data: { keywords }, usage })
const row = (keyword: string, results: number, extra: Record<string, unknown> = {}) =>
  ({ keyword, results, trend: [1, 2, 3], competition_level: 40, minCPC: 1000, maxCPC: 5000, difficulty: 55.5, isQuestion: false, keywordType: 'exact', ...extra })

describe('estimateCredits', () => {
  it('ý tưởng luôn 2 credit', () => { expect(estimateCredits('ideas', 1)).toBe(2); expect(estimateCredits('ideas', 5)).toBe(2) })
  it('volume: 1 credit mỗi 10 từ khóa, làm tròn lên', () => {
    expect(estimateCredits('volume', 1)).toBe(1)
    expect(estimateCredits('volume', 10)).toBe(1)
    expect(estimateCredits('volume', 11)).toBe(2)
    expect(estimateCredits('volume', 100)).toBe(10)
  })
  it('giới hạn ngày: đúng ngưỡng vẫn được, vượt thì không', () => {
    expect(dailyAllowance(198, 200, 2)).toEqual({ remaining: 2, allowed: true })
    expect(dailyAllowance(199, 200, 2)).toEqual({ remaining: 1, allowed: false })
    expect(dailyAllowance(500, 200, 1)).toEqual({ remaining: 0, allowed: false })
  })
})

describe('client', () => {
  it('gửi đúng địa chỉ, header Bearer và body của ideas', async () => {
    const f = vi.fn().mockResolvedValue(resp(200, okBody([row('a', 10)])))
    const out = await kwpIdeas(KEY, { keywords: ['seo'], targetSite: 'example.com', limit: 100 }, f)
    const [url, init] = f.mock.calls[0]
    expect(url).toBe('https://keywordplanner.vn/api/v1/keywords/ideas')
    expect(init.method).toBe('POST')
    expect(init.headers.Authorization).toBe(`Bearer ${KEY}`)
    expect(JSON.parse(init.body)).toEqual({ keywords: ['seo'], country: 'vn', lang: 'vi', limit: 100, sortBy: 'resultDESC', targetSite: 'example.com' })
    expect(out.usage.units).toBe(2)
  })
  it('volume gửi từ khóa và quốc gia', async () => {
    const f = vi.fn().mockResolvedValue(resp(200, okBody([row('a', 10)])))
    await kwpVolume(KEY, { keywords: ['a', 'b'] }, f)
    expect(f.mock.calls[0][0]).toBe('https://keywordplanner.vn/api/v1/keywords/volume')
    expect(JSON.parse(f.mock.calls[0][1].body)).toEqual({ keywords: ['a', 'b'], country: 'vn' })
  })
  it('usage thật của gói Trial: 200 nhưng apiIncluded=false', async () => {
    const real = { ok: true, data: { plan: 'Trial', apiIncluded: false, limit: 0, used: 0, remaining: 0, periodStart: '2026-12-01T00:00:00.000Z', periodEnd: null, perDay: 0, perMinute: null } }
    expect(await kwpUsage(KEY, vi.fn().mockResolvedValue(resp(200, real)))).toEqual({ plan: 'Trial', apiIncluded: false, used: 0, limit: 0, remaining: 0, units: null })
    expect(parseUsage({ ok: true, data: { plan: 'Starter', apiIncluded: true, limit: 10000, used: 3, remaining: 9997 } })).toMatchObject({ apiIncluded: true, remaining: 9997 })
  })
  it('lỗi 403 thật: body có error=PLAN_NO_API', async () => {
    const body = { ok: false, error: 'PLAN_NO_API', message: 'Your Trial plan does not include the API. Upgrade to Starter or Pro.' }
    expect((await kwpVolume(KEY, { keywords: ['a'] }, vi.fn().mockResolvedValue(resp(403, body))).catch(e => e)).code).toBe('plan_no_api')
  })
  it('usage: GET, đọc gói và credit còn lại, từ vỏ usage hoặc header', async () => {
    const f = vi.fn().mockResolvedValue(resp(200, { ok: true, usage: { plan: 'pro', used: 5, limit: 25000, remaining: 24995 } }))
    expect(await kwpUsage(KEY, f)).toMatchObject({ plan: 'pro', remaining: 24995 })
    expect(f.mock.calls[0][1].method).toBe('GET')
    expect(parseUsage({}, new Headers({ 'x-plan': 'starter', 'x-requests-remaining-month': '9000' }))).toMatchObject({ plan: 'starter', remaining: 9000 })
    expect(parseUsage('lạ')).toEqual({ plan: null, apiIncluded: null, used: null, limit: null, remaining: null, units: null })
  })

  const cases: [number, unknown, string][] = [
    [401, { error: 'UNAUTHORIZED' }, 'unauthorized'],
    [403, { error: 'PLAN_NO_API' }, 'plan_no_api'],
    [400, { error: 'INVALID_INPUT' }, 'invalid_input'],
    [429, { error: 'QUOTA_EXCEEDED' }, 'quota_exceeded'],
    [429, { error: 'DAILY_LIMIT' }, 'daily_limit'],
    [429, { error: 'RATE_LIMITED' }, 'rate_limited'],
    [429, { error: 'TOO_MANY_CONCURRENT' }, 'too_many_concurrent'],
    [429, 'không rõ', 'rate_limited'],
    [503, { error: 'SOURCE_UNAVAILABLE' }, 'source_unavailable'],
    [502, 'bad gateway', 'source_unavailable'],
  ]
  it.each(cases)('HTTP %i → %s, thông báo không chứa key hay nội dung phản hồi', async (status, body, code) => {
    const f = vi.fn().mockResolvedValue(resp(status, body, { 'retry-after': '12' }))
    const err = await kwpIdeas(KEY, { keywords: ['a'], limit: 50 }, f).catch(e => e)
    expect(err).toBeInstanceOf(KwpError)
    expect(err.code).toBe(code)
    expect(err.message).not.toContain(KEY)
    expect(err.message).not.toContain('kwp_live')
    expect(err.message.startsWith(ERROR_TEXT[code as keyof typeof ERROR_TEXT])).toBe(true)
  })
  it('429 RATE_LIMITED kèm số giây chờ từ Retry-After', async () => {
    const f = vi.fn().mockResolvedValue(resp(429, { error: 'RATE_LIMITED' }, { 'retry-after': '12' }))
    const err = await kwpUsage(KEY, f).catch(e => e)
    expect(err.retryAfter).toBe(12)
    expect(err.message).toContain('12 giây')
  })
  it('lỗi mạng hoặc quá thời gian → network, không lộ key', async () => {
    const err = await kwpUsage(KEY, vi.fn().mockRejectedValue(new Error(`boom ${KEY}`))).catch(e => e)
    expect(err.code).toBe('network')
    expect(err.message).not.toContain(KEY)
  })
  it('JSON hỏng → bad_response; ok:false → bad_response', async () => {
    expect((await kwpUsage(KEY, vi.fn().mockResolvedValue(resp(200, '<html>'))).catch(e => e)).code).toBe('bad_response')
    expect((await kwpIdeas(KEY, { keywords: ['a'], limit: 50 }, vi.fn().mockResolvedValue(resp(200, { ok: false }))).catch(e => e)).code).toBe('bad_response')
  })
  it('classify: mã không biết là bad_response', () => { expect(classify(418, '')).toBe('bad_response') })
})

describe('normalizeRows', () => {
  it('sắp theo volume giảm dần, hòa thì theo chữ cái', () => {
    const out = normalizeRows([row('b', 10), row('a', 10), row('c', 99)])
    expect(out.map(r => r.keyword)).toEqual(['c', 'a', 'b'])
  })
  it('đọc CPC VND, độ khó, câu hỏi, loại', () => {
    expect(normalizeRows([row('x', 5, { isQuestion: true })])[0]).toEqual({
      keyword: 'x', volume: 5, trend: [1, 2, 3], competition: 40, minCpc: 1000, maxCpc: 5000, difficulty: 55.5, isQuestion: true, type: 'exact',
    })
  })
  it('thiếu trường không làm vỡ; bỏ dòng không có từ khóa', () => {
    const out = normalizeRows([{ keyword: 'a' }, { results: 3 }, null, 'x', { keyword: '  ' }])
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ keyword: 'a', volume: 0, trend: [], minCpc: null, maxCpc: null, competition: null, difficulty: null, isQuestion: false, type: null })
  })
  it('không phải mảng → bad_response', () => { expect(() => normalizeRows(undefined)).toThrow(KwpError) })
})

describe('guard', () => {
  it('parseKeywords: theo dòng, bỏ trùng không phân biệt hoa thường, gộp khoảng trắng', () => {
    expect(parseKeywords('SEO  Tools\r\nseo tools\n\n  Khóa học \n')).toEqual(['SEO Tools', 'Khóa học'])
  })
  it('ý tưởng: tối đa 5 từ khóa gốc, volume tối đa 100', () => {
    expect(validateInput({ kind: 'ideas', text: 'a\nb\nc\nd\ne\nf', limit: 50 })).toHaveProperty('error')
    expect(validateInput({ kind: 'ideas', text: 'a\nb\nc\nd\ne', limit: 50 })).toHaveProperty('input')
    const hundred = Array.from({ length: 100 }, (_, i) => `k${i}`).join('\n')
    expect(validateInput({ kind: 'volume', text: hundred, limit: 0 })).toHaveProperty('input')
    expect(validateInput({ kind: 'volume', text: hundred + '\nk100', limit: 0 })).toHaveProperty('error')
  })
  it('từ chối từ khóa quá dài, ký tự điều khiển, chế độ lạ, rỗng', () => {
    expect(validateInput({ kind: 'volume', text: 'a'.repeat(81), limit: 0 })).toHaveProperty('error')
    expect(validateInput({ kind: 'volume', text: 'a\u0007b', limit: 0 })).toHaveProperty('error')
    expect(validateInput({ kind: 'hack', text: 'a', limit: 0 })).toHaveProperty('error')
    expect(validateInput({ kind: 'volume', text: '  \n ', limit: 0 })).toHaveProperty('error')
    expect(validateInput({ kind: 'ideas', text: '', limit: 50 })).toHaveProperty('error')
  })
  it('ý tưởng chỉ cần domain đối thủ; số kết quả ngoài 50/100/200 về 50', () => {
    expect(validateInput({ kind: 'ideas', text: '', limit: 77, targetSite: 'https://www.Example.com/' })).toEqual({ input: { kind: 'ideas', keywords: [], targetSite: 'example.com', limit: 50 } })
    expect(validateInput({ kind: 'ideas', text: 'a', limit: 200 })).toMatchObject({ input: { limit: 200 } })
  })
  it('parseTargetSite: chấp nhận tên miền, từ chối đường dẫn, cổng, khoảng trắng', () => {
    expect(parseTargetSite('Shop.Example.vn')).toEqual({ value: 'shop.example.vn' })
    expect(parseTargetSite('')).toEqual({})
    for (const bad of ['example', 'a b.com', 'example.com/x?y=1', 'example.com:8080', 'ex_ample.com', '<script>.com']) expect(parseTargetSite(bad)).toHaveProperty('error')
  })
  it('cacheKey: không phân biệt hoa thường, khoảng trắng, thứ tự; khác chế độ/domain/số dòng thì khác khóa', () => {
    const a = cacheKey({ kind: 'ideas', keywords: ['SEO', 'Tools'], limit: 50 })
    expect(cacheKey({ kind: 'ideas', keywords: ['tools', 'seo'], limit: 50 })).toEqual(a)
    expect(cacheKey({ kind: 'ideas', keywords: ['seo', 'tools'], limit: 100 })).not.toEqual(a)
    expect(cacheKey({ kind: 'ideas', keywords: ['seo', 'tools'], limit: 50, targetSite: 'x.com' })).not.toEqual(a)
    expect(cacheKey({ kind: 'volume', keywords: ['seo', 'tools'], limit: 0 }).kind).toBe('kwp_volume')
    expect(a.kind).toBe('kwp_ideas')
  })
  it('seedLabel hiện từ khóa và domain', () => {
    const { seed } = cacheKey({ kind: 'ideas', keywords: ['b', 'a'], limit: 50, targetSite: 'x.com' })
    expect(seedLabel(seed)).toBe('a, b, @x.com')
  })
  it('runExclusive chạy tuần tự, lỗi của việc trước không chặn việc sau', async () => {
    const log: string[] = []
    const slow = runExclusive(async () => { log.push('a1'); await new Promise(r => setTimeout(r, 20)); log.push('a2') })
    const boom = runExclusive(async () => { log.push('b'); throw new Error('x') })
    const last = runExclusive(async () => { log.push('c'); return 7 })
    await expect(boom).rejects.toThrow('x')
    expect(await last).toBe(7)
    await slow
    expect(log).toEqual(['a1', 'a2', 'b', 'c'])
  })
})

function fakeStore(over: Partial<{ key: string | null; limit: number; used: number; cached: { id: string; createdAt: string; rows: KwpRow[] } | null; failSave: boolean }> = {}) {
  const s = { key: 'k' as string | null, limit: 200, used: 0, cached: null as { id: string; createdAt: string; rows: KwpRow[] } | null, failSave: false, ...over }
  const usage: number[] = []
  const runs: unknown[] = []
  const store: KwpStore = {
    getKey: async () => s.key,
    dailyLimit: async () => s.limit,
    usedToday: async () => s.used + usage.reduce((a, b) => a + b, 0),
    findCached: async () => s.cached,
    recordUsage: async c => { usage.push(c) },
    saveRun: async r => { if (s.failSave) throw new Error('db'); runs.push(r); return { id: 'run1', createdAt: '2026-12-19T01:00:00.000Z' } },
  }
  return { store, usage, runs }
}
const ideas = { kind: 'ideas' as const, keywords: ['seo'], limit: 50 }

describe('runResearch', () => {
  it('thành công: gọi API một lần, ghi usage đúng credit API báo, lưu kết quả không chứa key', async () => {
    const f = vi.fn().mockResolvedValue(resp(200, okBody([row('seo', 100), row('seo tools', 500)])))
    const { store, usage, runs } = fakeStore()
    const r = await runResearch(store, ideas, 'u1', f)
    expect(r).toMatchObject({ ok: true, cached: false, credits: 2, remainingToday: 198 })
    if (r.ok) expect(r.rows.map(x => x.keyword)).toEqual(['seo tools', 'seo'])
    expect(f).toHaveBeenCalledTimes(1)
    expect(usage).toEqual([2])
    expect(JSON.stringify(runs)).not.toContain('kwp_live')
    expect(runs[0]).toMatchObject({ kind: 'kwp_ideas', credits: 2, userId: 'u1' })
  })
  it('trúng bản lưu trong 24 giờ: không gọi API, không tăng usage, ghi "đã lưu"', async () => {
    const f = vi.fn()
    const cached = { id: 'r0', createdAt: '2026-12-19T00:00:00.000Z', rows: [] as KwpRow[] }
    const { store, usage } = fakeStore({ cached })
    const r = await runResearch(store, ideas, 'u1', f)
    expect(r).toMatchObject({ ok: true, cached: true, credits: 0, createdAt: cached.createdAt })
    expect(f).not.toHaveBeenCalled()
    expect(usage).toEqual([])
  })
  it('tra bản lưu với mốc 24 giờ trước', async () => {
    const { store } = fakeStore()
    const spy = vi.spyOn(store, 'findCached')
    await runResearch(store, ideas, 'u1', vi.fn().mockResolvedValue(resp(200, okBody([]))), () => new Date('2026-12-19T12:00:00.000Z'))
    expect(spy.mock.calls[0][2]).toBe('2026-12-18T12:00:00.000Z')
  })
  it('vượt giới hạn ngày: từ chối trước khi gọi API', async () => {
    const f = vi.fn()
    const { store } = fakeStore({ used: 199 })
    const r = await runResearch(store, ideas, 'u1', f)
    expect(r).toMatchObject({ ok: false })
    if (!r.ok) expect(r.error).toContain('giới hạn')
    expect(f).not.toHaveBeenCalled()
  })
  it('đúng ngưỡng ngày vẫn chạy', async () => {
    const f = vi.fn().mockResolvedValue(resp(200, okBody([row('a', 1)])))
    expect(await runResearch(fakeStore({ used: 198 }).store, ideas, 'u1', f)).toMatchObject({ ok: true, remainingToday: 0 })
  })
  it('hai lần bấm gần nhau không cùng vượt giới hạn', async () => {
    const f = vi.fn().mockImplementation(async () => resp(200, okBody([row('a', 1)])))
    const { store } = fakeStore({ used: 196 })
    const [a, b, c] = await Promise.all([
      runResearch(store, { ...ideas, keywords: ['một'] }, 'u1', f),
      runResearch(store, { ...ideas, keywords: ['hai'] }, 'u1', f),
      runResearch(store, { ...ideas, keywords: ['ba'] }, 'u1', f),
    ])
    expect([a.ok, b.ok, c.ok]).toEqual([true, true, false])
    expect(f).toHaveBeenCalledTimes(2)
  })
  it('chưa có key: báo chưa kết nối, không gọi API', async () => {
    const f = vi.fn()
    const r = await runResearch(fakeStore({ key: null }).store, ideas, 'u1', f)
    expect(r).toMatchObject({ ok: false })
    expect(f).not.toHaveBeenCalled()
  })
  it('lỗi API: báo lỗi tiếng Việt, không ghi usage, không lưu kết quả, không lộ key', async () => {
    const { store, usage, runs } = fakeStore({ key: KEY })
    const r = await runResearch(store, ideas, 'u1', vi.fn().mockResolvedValue(resp(429, { error: 'QUOTA_EXCEEDED' })))
    expect(r).toMatchObject({ ok: false })
    if (!r.ok) { expect(r.error).toContain('hết credit'); expect(r.error).not.toContain(KEY) }
    expect(usage).toEqual([])
    expect(runs).toEqual([])
  })
  it('định dạng lạ: lỗi, không tốn usage', async () => {
    const { store, usage } = fakeStore()
    expect(await runResearch(store, ideas, 'u1', vi.fn().mockResolvedValue(resp(200, { ok: true, data: {} })))).toMatchObject({ ok: false })
    expect(usage).toEqual([])
  })
  it('đã tốn credit mà lưu bản sao lỗi thì vẫn trả kết quả cho người dùng', async () => {
    const { store } = fakeStore({ failSave: true })
    const r = await runResearch(store, ideas, 'u1', vi.fn().mockResolvedValue(resp(200, okBody([row('a', 1)]))))
    expect(r).toMatchObject({ ok: true, cached: false })
  })
  it('volume: ước tính credit theo số từ khóa khi API không báo units', async () => {
    const f = vi.fn().mockResolvedValue(resp(200, okBody([row('a', 1)], { plan: 'starter' })))
    const { store, usage } = fakeStore()
    await runResearch(store, { kind: 'volume', keywords: Array.from({ length: 25 }, (_, i) => `k${i}`), limit: 0 }, 'u1', f)
    expect(usage).toEqual([3])
  })
})

describe('CSV', () => {
  it('từ khóa bắt đầu bằng = + - @ không thành công thức', () => {
    const csv = toCsv(['Từ khóa', 'Volume'], ['=cmd|x', '+1', '-2', '@SUM(A1)', 'bình thường'].map(k => [k, 10]))
    for (const bad of ['=cmd|x', '+1', '-2', '@SUM(A1)']) {
      expect(csv).toContain(`'${bad}`)
      expect(csv).not.toMatch(new RegExp(`(^|\\n)${bad.replace(/[|()+]/g, '\\$&')},`))
    }
    expect(csv).toContain('bình thường,10')
  })
})
