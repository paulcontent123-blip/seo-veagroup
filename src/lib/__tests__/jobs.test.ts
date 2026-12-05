import { describe, expect, it } from 'vitest'
import { checkCronAuth, MIN_SECRET_LENGTH } from '../jobs/auth'
import { pingOne } from '../jobs/ping'
import { mapLimit } from '../jobs/pool'
import { isTransient, withRetry } from '../jobs/retry'
import { missingRange } from '../jobs/plan-range'
import { reconcileAlerts, type ActiveAlert } from '../jobs/reconcile-alerts'
import { buildAlertConfig } from '../jobs/rules-config'
import { resolveProvider } from '../providers'
import { addDays } from '../dates'
import { ALL_HOSTNAMES } from '../catalog'
import { generateGscDaily, generateGa4Daily, generateUptime, MOCK_DAYS, SCENARIOS } from '../mock/generator'
import { DEFAULT_ALERT_PARAMS, evaluateAlerts, type AlertDraft } from '../rules/alerts'

const SECRET = 'a-very-long-random-secret-123456'

describe('checkCronAuth', () => {
  it('đúng secret → ok', () => expect(checkCronAuth(`Bearer ${SECRET}`, SECRET)).toBe('ok'))
  it('sai / thiếu header / sai định dạng → unauthorized', () => {
    expect(checkCronAuth('Bearer nope-nope-nope-nope', SECRET)).toBe('unauthorized')
    expect(checkCronAuth(null, SECRET)).toBe('unauthorized')
    expect(checkCronAuth(SECRET, SECRET)).toBe('unauthorized')
    expect(checkCronAuth('Basic abc', SECRET)).toBe('unauthorized')
    expect(checkCronAuth(`Bearer ${SECRET}x`, SECRET)).toBe('unauthorized')
  })
  it('server thiếu hoặc đặt secret quá ngắn → not_configured, kể cả khi client gửi đúng chuỗi đó', () => {
    expect(checkCronAuth(`Bearer ${SECRET}`, undefined)).toBe('not_configured')
    expect(checkCronAuth('Bearer ', '')).toBe('not_configured')
    const short = 'x'.repeat(MIN_SECRET_LENGTH - 1)
    expect(checkCronAuth(`Bearer ${short}`, short)).toBe('not_configured')
  })
})

describe('missingRange', () => {
  const END = '2026-11-30'
  it('DB trống → lấy đủ maxDays', () => {
    expect(missingRange(null, END, MOCK_DAYS)).toEqual({ from: addDays(END, -(MOCK_DAYS - 1)), to: END })
  })
  it('đã có đến hôm trước → đúng 1 ngày', () => {
    expect(missingRange(addDays(END, -1), END, MOCK_DAYS)).toEqual({ from: END, to: END })
  })
  it('đã đủ hoặc vượt → null', () => {
    expect(missingRange(END, END, MOCK_DAYS)).toBeNull()
    expect(missingRange(addDays(END, 2), END, MOCK_DAYS)).toBeNull()
  })
  it('dữ liệu quá cũ → không lấy quá maxDays', () => {
    expect(missingRange('2020-01-01', END, MOCK_DAYS)).toEqual({ from: addDays(END, -(MOCK_DAYS - 1)), to: END })
  })
})

const draft = (hostname: string, type: AlertDraft['type'], over: Partial<AlertDraft> = {}): AlertDraft => ({
  hostname, type, severity: 'high', message: 'm', metrics: { a: 1 }, ...over,
})
const active = (id: string, hostname: string, type: string, over: Partial<ActiveAlert> = {}): ActiveAlert => ({
  id, hostname, type, status: 'open', severity: 'high', message: 'm', periodStart: null, periodEnd: null, metrics: { a: 1 }, ...over,
})
const ALL = new Set(['click_drop', 'position_drop', 'slow_response', 'site_down'])

describe('reconcileAlerts', () => {
  it('chưa có → thêm mới', () => {
    const r = reconcileAlerts([draft('a.com', 'click_drop')], [], ALL)
    expect(r.toInsert).toHaveLength(1)
    expect(r.toUpdate).toEqual([])
    expect(r.toResolve).toEqual([])
  })
  it('đã có và đổi nội dung → cập nhật, không tạo trùng', () => {
    const r = reconcileAlerts([draft('a.com', 'click_drop', { severity: 'critical' })], [active('1', 'a.com', 'click_drop')], ALL)
    expect(r.toInsert).toEqual([])
    expect(r.toUpdate.map(u => u.id)).toEqual(['1'])
  })
  it('metrics giống nhau nhưng khác thứ tự khóa (jsonb) → vẫn coi là y hệt, không cập nhật thừa', () => {
    const d = draft('a.com', 'click_drop', { metrics: { clicks: 10, prevClicks: 20, dropPct: 50 } })
    const a = active('1', 'a.com', 'click_drop', { metrics: { dropPct: 50, clicks: 10, prevClicks: 20 } })
    expect(reconcileAlerts([d], [a], ALL)).toEqual({ toInsert: [], toUpdate: [], toResolve: [] })
  })
  it('đã có và y hệt → không làm gì', () => {
    const r = reconcileAlerts([draft('a.com', 'click_drop')], [active('1', 'a.com', 'click_drop')], ALL)
    expect(r).toEqual({ toInsert: [], toUpdate: [], toResolve: [] })
  })
  it('điều kiện hết → resolve; cảnh báo acked vẫn được giữ trạng thái khi còn điều kiện', () => {
    const r = reconcileAlerts([draft('b.com', 'site_down', { severity: 'critical' })],
      [active('1', 'a.com', 'click_drop'), active('2', 'b.com', 'site_down', { status: 'acked' })], ALL)
    expect(r.toResolve).toEqual(['1'])
    expect(r.toUpdate.map(u => u.id)).toEqual(['2']) // chỉ cập nhật nội dung, không có trường status để đổi
  })
  it('scope chặn đóng nhầm loại ngoài phạm vi', () => {
    const uptimeScope = new Set(['site_down', 'slow_response'])
    const r = reconcileAlerts([], [active('1', 'a.com', 'click_drop'), active('2', 'a.com', 'slow_response')], uptimeScope)
    expect(r.toResolve).toEqual(['2'])
  })
  it('draft ngoài scope bị bỏ qua', () => {
    const r = reconcileAlerts([draft('a.com', 'click_drop')], [], new Set(['site_down']))
    expect(r.toInsert).toEqual([])
  })
})

describe('buildAlertConfig', () => {
  it('thiếu dòng → dùng mặc định', () => {
    const { params, disabled } = buildAlertConfig([])
    expect(params).toEqual(DEFAULT_ALERT_PARAMS)
    expect(disabled.size).toBe(0)
  })
  it('enabled=false vào disabled; params một phần được ghép với mặc định; rác bị bỏ', () => {
    const { params, disabled } = buildAlertConfig([
      { type: 'click_drop', params: { high_pct: 15, bogus: 9, critical_pct: 'x' }, enabled: false },
      { type: 'loai_la', params: { a: 1 }, enabled: true },
    ])
    expect(disabled.has('click_drop')).toBe(true)
    expect(params.click_drop).toEqual({ ...DEFAULT_ALERT_PARAMS.click_drop, high_pct: 15 })
    expect(DEFAULT_ALERT_PARAMS.click_drop.high_pct).toBe(20) // không làm hỏng mặc định
  })
})

describe('resolveProvider', () => {
  it('mock ở production bị từ chối (409)', () => {
    expect(resolveProvider({ APP_ENV: 'production', DATA_SOURCE: 'mock' }, '2026-11-30')).toMatchObject({ ok: false, status: 409 })
  })
  it('production chưa đặt DATA_SOURCE → coi là live, chưa hỗ trợ (501)', () => {
    expect(resolveProvider({ APP_ENV: 'production' }, '2026-11-30')).toMatchObject({ ok: false, status: 501 })
  })
  it('giá trị lạ bị từ chối', () => {
    expect(resolveProvider({ DATA_SOURCE: 'abc' }, '2026-11-30')).toMatchObject({ ok: false, status: 409 })
  })
  it('dev mặc định mock, trả cùng số liệu với generator', async () => {
    const END = '2026-11-30'
    const r = resolveProvider({ APP_ENV: 'development' }, END)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const from = addDays(END, -(MOCK_DAYS - 1))
    expect(await r.provider.fetchGscDaily('nothue.com', from, END)).toEqual(generateGscDaily('nothue.com', from, END, END))
    expect(await r.provider.fetchGa4Daily('nothue.com', from, END)).toEqual(generateGa4Daily('nothue.com', from, END, END))
  })
})

describe('kịch bản mock qua provider → luật cảnh báo', () => {
  it('ra đúng 3 cảnh báo mẫu', async () => {
    const END = '2026-11-30'
    const p = resolveProvider({ APP_ENV: 'development' }, END)
    if (!p.ok) throw new Error('provider')
    const from = addDays(END, -29)
    const gsc = (await Promise.all(ALL_HOSTNAMES.map(h => p.provider.fetchGscDaily(h, from, END)))).flat()
    const uptime = ALL_HOSTNAMES.flatMap(h => generateUptime(h, new Date('2026-12-04T00:00:00Z')))
    const alerts = evaluateAlerts({ hostnames: ALL_HOSTNAMES, gsc, uptime, dataEnd: END })
    const has = (h: string, t: string) => alerts.some(a => a.hostname === h && a.type === t)
    expect(has(SCENARIOS.clickDrop.hostname, 'click_drop')).toBe(true)
    expect(has(SCENARIOS.positionDrop.hostname, 'position_drop')).toBe(true)
    expect(has(SCENARIOS.slow.hostname, 'slow_response')).toBe(true)
  })
})

function fakeFetch(handler: (url: URL) => Response | Promise<Response>): typeof fetch {
  return (async (input: RequestInfo | URL) => handler(new URL(String(input)))) as typeof fetch
}

describe('pingOne', () => {
  it('200 → ok, có responseMs', async () => {
    let t = 1000
    const r = await pingOne('a.com', { fetchImpl: fakeFetch(() => new Response('ok', { status: 200 })), now: () => (t += 120) })
    expect(r).toEqual({ ok: true, statusCode: 200, responseMs: 120, error: null })
  })
  it('301 rồi 200 → ok, theo chuyển hướng', async () => {
    const seen: string[] = []
    const r = await pingOne('a.com', {
      fetchImpl: fakeFetch(u => {
        seen.push(u.href)
        return u.hostname === 'a.com' ? new Response(null, { status: 301, headers: { location: 'https://www.a.com/' } }) : new Response('ok', { status: 200 })
      }),
    })
    expect(r.ok).toBe(true)
    expect(r.statusCode).toBe(200)
    expect(seen).toEqual(['https://a.com/', 'https://www.a.com/'])
  })
  it('500 → ok=false nhưng có statusCode', async () => {
    const r = await pingOne('a.com', { fetchImpl: fakeFetch(() => new Response('x', { status: 503 })) })
    expect(r).toMatchObject({ ok: false, statusCode: 503, error: null })
  })
  it('lỗi mạng → statusCode null, error có nội dung', async () => {
    const r = await pingOne('a.com', {
      fetchImpl: (async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } }) }) as typeof fetch,
    })
    expect(r).toEqual({ ok: false, statusCode: null, responseMs: null, error: 'ENOTFOUND' })
  })
  it('quá thời gian → error timeout', async () => {
    const r = await pingOne('a.com', {
      timeoutMs: 20,
      fetchImpl: ((_u: unknown, init?: RequestInit) => new Promise((_res, rej) => {
        init?.signal?.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })))
      })) as typeof fetch,
    })
    expect(r).toMatchObject({ ok: false, statusCode: null, error: 'timeout' })
  })
  it('chuyển hướng tới http, IP hoặc localhost bị từ chối (chống SSRF)', async () => {
    for (const target of ['http://a.com/', 'https://127.0.0.1/', 'https://169.254.169.254/', 'https://localhost/', 'https://[::1]/']) {
      const r = await pingOne('a.com', { fetchImpl: fakeFetch(() => new Response(null, { status: 302, headers: { location: target } })) })
      expect(r.ok, target).toBe(false)
      expect(r.error, target).toMatch(/không cho phép/)
    }
  })
  it('hostname dạng IP bị từ chối ngay, không gọi fetch', async () => {
    let called = false
    const r = await pingOne('127.0.0.1', { fetchImpl: fakeFetch(() => { called = true; return new Response('x') }) })
    expect(called).toBe(false)
    expect(r.ok).toBe(false)
  })
  it('chuỗi chuyển hướng quá dài dừng ở giới hạn, không lặp vô hạn', async () => {
    let n = 0
    const r = await pingOne('a.com', {
      maxRedirects: 3,
      fetchImpl: fakeFetch(() => { n++; return new Response(null, { status: 302, headers: { location: 'https://a.com/loop' } }) }),
    })
    expect(n).toBe(4)
    expect(r.statusCode).toBe(302)
  })
})

describe('mapLimit', () => {
  it('giữ thứ tự và không vượt giới hạn song song', async () => {
    let cur = 0, max = 0
    const out = await mapLimit([1, 2, 3, 4, 5, 6, 7], 3, async n => {
      cur++; max = Math.max(max, cur)
      await new Promise(r => setTimeout(r, 5))
      cur--
      return n * 2
    })
    expect(out).toEqual([2, 4, 6, 8, 10, 12, 14])
    expect(max).toBeLessThanOrEqual(3)
  })
})

describe('withRetry / isTransient', () => {
  it('nhận diện lỗi mạng tạm thời, không nhận lỗi dữ liệu', () => {
    expect(isTransient('gsc_queries: TypeError: fetch failed')).toBe(true)
    expect(isTransient('read ECONNRESET')).toBe(true)
    expect(isTransient('upstream returned 503')).toBe(true)
    expect(isTransient('gsc_daily: new row violates check constraint "gsc_daily_values_chk"')).toBe(false)
  })
  it('thử lại lỗi tạm thời rồi thành công', async () => {
    let n = 0
    const slept: number[] = []
    const r = await withRetry(async () => { if (++n < 3) throw new Error('fetch failed'); return 'ok' }, { sleep: async ms => { slept.push(ms) } })
    expect(r).toBe('ok')
    expect(n).toBe(3)
    expect(slept).toEqual([800, 1600])
  })
  it('hết số lần thử thì ném lỗi cuối', async () => {
    let n = 0
    await expect(withRetry(async () => { n++; throw new Error('fetch failed') }, { attempts: 3, sleep: async () => {} })).rejects.toThrow('fetch failed')
    expect(n).toBe(3)
  })
  it('lỗi dữ liệu không được thử lại', async () => {
    let n = 0
    await expect(withRetry(async () => { n++; throw new Error('violates check constraint') }, { sleep: async () => {} })).rejects.toThrow()
    expect(n).toBe(1)
  })
})

describe('slow_response cần đủ số lần đo', () => {
  const host = 'a.com'
  const checks = (ms: number[]) => ms.map((responseMs, i) => ({
    hostname: host, checkedAt: `2026-12-05T0${i}:00:00Z`, statusCode: 200, ok: true, responseMs,
  }))
  const run = (ms: number[], params = DEFAULT_ALERT_PARAMS) =>
    evaluateAlerts({ hostnames: [host], gsc: [], uptime: checks(ms), dataEnd: '2026-12-02', params })
      .filter(a => a.type === 'slow_response')

  it('một lần đo chậm không sinh cảnh báo', () => expect(run([5000])).toEqual([]))
  it('hai lần đo chậm vẫn chưa đủ (mặc định cần 3)', () => expect(run([1500, 1500])).toEqual([]))
  it('đủ 3 lần đo và trung bình vượt ngưỡng → cảnh báo, ghi số lần đo', () => {
    const [a] = run([1200, 1300, 1400])
    expect(a.severity).toBe('high')
    expect(a.metrics.checks).toBe(3)
    expect(a.message).toContain('3 lần đo')
  })
  it('đủ 3 lần nhưng trung bình dưới ngưỡng → không cảnh báo', () => expect(run([100, 120, 900])).toEqual([]))
  it('đổi min_checks=1 trong alert_rules thì một lần đo là đủ', () => {
    const p = { ...DEFAULT_ALERT_PARAMS, slow_response: { ...DEFAULT_ALERT_PARAMS.slow_response, min_checks: 1 } }
    expect(run([5000], p)).toHaveLength(1)
  })
  it('alert_rules cũ chưa có min_checks vẫn nhận mặc định 3', () => {
    const { params } = buildAlertConfig([{ type: 'slow_response', params: { threshold_ms: 500, high_ms: 1000 }, enabled: true }])
    expect(params.slow_response.min_checks).toBe(3)
  })
})
