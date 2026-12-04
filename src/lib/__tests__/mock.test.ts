import { describe, expect, it } from 'vitest'
import { generateGscDaily, generateQueries, generateUptime, NO_DATA_HOSTS, SCENARIOS } from '../mock/generator'
import { evaluateAlerts } from '../rules/alerts'
import { isDeployed } from '../rules/deployed'
import { buildSeoActions } from '../rules/seo-actions'
import { summarize } from '../aggregate'
import { addDays } from '../dates'
import { ALL_HOSTNAMES } from '../catalog'

const END = '2026-11-30'
const FROM = addDays(END, -179)

describe('mock generator', () => {
  it('cùng seed → cùng số', () => {
    const a = generateGscDaily('nothue.com', FROM, END, END)
    const b = generateGscDaily('nothue.com', FROM, END, END)
    expect(a).toEqual(b)
    expect(a).toHaveLength(180)
  })

  it('quan hệ chỉ số hợp lý', () => {
    for (const r of generateGscDaily('nothue.com', FROM, END, END)) {
      expect(r.impressions).toBeGreaterThanOrEqual(r.clicks)
      expect(r.ctr).toBeCloseTo(r.clicks / r.impressions, 5)
      expect(r.position).toBeGreaterThan(0)
    }
  })

  it('domain chưa deploy không có dữ liệu', () => {
    for (const h of NO_DATA_HOSTS) expect(generateGscDaily(h, FROM, END, END)).toEqual([])
  })

  it('keyword: không trùng và đúng số lượng', () => {
    const q = generateQueries('nothue.com', END, END, END, 60)
    const names = q.map(r => r.query)
    expect(new Set(names).size).toBe(names.length)
    expect(names.length).toBeGreaterThan(20)
  })
})

describe('rules engine trên dữ liệu mock', () => {
  const hosts = ALL_HOSTNAMES
  const gsc = hosts.flatMap(h => generateGscDaily(h, FROM, END, END))
  const now = new Date('2026-12-03T06:00:00Z')
  const uptime = hosts.flatMap(h => generateUptime(h, now))
  const alerts = evaluateAlerts({ hostnames: hosts, gsc, uptime, dataEnd: END })
  const has = (host: string, type: string) => alerts.find(a => a.hostname === host && a.type === type)

  it('bắt đúng 4 kịch bản cố ý', () => {
    expect(has(SCENARIOS.clickDrop.hostname, 'click_drop')?.severity).toBe('critical')
    expect(has(SCENARIOS.positionDrop.hostname, 'position_drop')).toBeTruthy()
    expect(has(SCENARIOS.slow.hostname, 'slow_response')).toBeTruthy()
    expect(has(SCENARIOS.down.hostname, 'site_down')?.severity).toBe('critical')
  })

  it('không báo nhầm cho domain bình thường', () => {
    expect(alerts.filter(a => a.hostname === 'nothue.com')).toEqual([])
  })

  it('domain chưa deploy không sinh cảnh báo (không có dữ liệu để so)', () => {
    for (const h of NO_DATA_HOSTS) expect(alerts.filter(a => a.hostname === h)).toEqual([])
  })

  it('cảnh báo sắp xếp critical trước', () => {
    expect(alerts[0].severity).toBe('critical')
  })
})

describe('aggregate / rules phụ', () => {
  it('vị trí trung bình có trọng số theo impressions', () => {
    const s = summarize([
      { date: 'a', clicks: 1, impressions: 900, position: 10 },
      { date: 'b', clicks: 1, impressions: 100, position: 20 },
    ])
    expect(s.position).toBeCloseTo(11, 5) // không phải 15 (trung bình cộng đơn giản)
  })

  it('luật deployed theo thứ tự ưu tiên', () => {
    expect(isDeployed({ override: false, hasGscData: true, lastUptimeOk: true })).toBe(false)
    expect(isDeployed({ override: true, hasGscData: false, lastUptimeOk: false })).toBe(true)
    expect(isDeployed({ override: null, hasGscData: true, lastUptimeOk: null })).toBe(true)
    expect(isDeployed({ override: null, hasGscData: false, lastUptimeOk: true })).toBe(true)
    expect(isDeployed({ override: null, hasGscData: false, lastUptimeOk: false })).toBe(false)
  })

  it('SEO actions: CTR thấp và vị trí > 20', () => {
    const a = buildSeoActions('x.com', { clicks: 5, impressions: 5000, ctr: 0.001, position: 25, days: 28 })
    expect(a.some(x => x.priority === 'high')).toBe(true)
    expect(a.length).toBeGreaterThanOrEqual(3)
    expect(buildSeoActions('x.com', { clicks: 0, impressions: 0, ctr: 0, position: 0, days: 0 })).toEqual([])
  })
})

import { buildInsight } from '../rules/insight'

describe('AI Insight', () => {
  const base = { hostname: 'x.com', name: 'X', groupSlug: 'booking', alerts: [] as never[] }
  const q = (query: string, clicks: number, impressions: number, position: number) =>
    ({ query, clicks, impressions, ctr: clicks / impressions, position })
  const cur = { clicks: 1000, impressions: 40000, ctr: 0.025, position: 9, days: 28 }
  const prev = { clicks: 1500, impressions: 40000, ctr: 0.0375, position: 9, days: 28 }

  it('chưa có dữ liệu: hướng dẫn kết nối + gợi ý ngành, không có số liệu', () => {
    const r = buildInsight({ ...base, cur: { clicks: 0, impressions: 0, ctr: 0, position: 0, days: 0 }, prev, queries: [] })
    expect(r.summary[0]).toContain('chưa có dữ liệu')
    expect(r.items.some(i => i.kind === 'tip')).toBe(true)
    expect(r.items.map(i => i.text).join(' ')).not.toMatch(/\d+\s?%/)
  })

  it('tóm tắt nêu đúng hướng thay đổi, không in dấu âm kép', () => {
    const r = buildInsight({ ...base, cur, prev, queries: [] })
    expect(r.summary[0]).toContain('giảm 33,3%')
    expect(r.summary[0]).not.toContain('-')
  })

  it('phát hiện phụ thuộc một từ khóa, cơ hội top 3 và trang 2', () => {
    const r = buildInsight({
      ...base, cur, prev,
      queries: [q('a', 600, 20000, 2), q('b', 100, 5000, 7), q('c', 40, 4000, 14), q('d', 20, 2000, 3)],
    })
    const kinds = r.items.map(i => i.kind)
    expect(r.items.some(i => i.kind === 'warning' && i.text.includes('“a”'))).toBe(true)
    expect(r.items.some(i => i.kind === 'opportunity' && i.text.includes('“b”'))).toBe(true)
    expect(r.items.some(i => i.kind === 'opportunity' && i.text.includes('“c”'))).toBe(true)
    expect(kinds.indexOf('warning')).toBeLessThan(kinds.indexOf('opportunity')) // cảnh báo lên trước
  })

  it('bỏ qua từ khóa quá ít impressions và giới hạn số mục', () => {
    const few = buildInsight({ ...base, cur, prev, queries: [q('rare', 5, 50, 8)] })
    expect(few.items.some(i => i.text.includes('rare'))).toBe(false)
    const alerts = Array.from({ length: 10 }, (_, n) => ({ id: String(n), hostname: 'x.com', type: 't', severity: 'high' as const, message: `m${n}`, status: 'open' as const, createdAt: '' }))
    expect(buildInsight({ ...base, cur, prev, queries: [], alerts }).items.length).toBeLessThanOrEqual(6)
  })
})
