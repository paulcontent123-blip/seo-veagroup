import { describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { AuditPage } from '../seo/google-facts'
import { emptyPage, parsePage } from '../seo/parse'
import { findIssues } from '../seo/rules'
import { attachSpeed, speedObserved, speedState, type SpeedSample } from '../seo/speed-facts'
import { diffIssues, type TrackRow } from '../seo/tracking'
import { loadSpeedFacts, recordTracking } from '../seo/tracking-io'

const URL_A = 'https://a.com/trang'
const at = (hours: number) => new Date(Date.UTC(2026, 11, 1) + hours * 3_600_000).toISOString()
const m = (hours: number, over: Partial<SpeedSample> = {}): SpeedSample =>
  ({ url: URL_A, testedAt: at(hours), performance: 90, lcpMs: 1000, cls: 0, images: [], tips: [], field: null, error: null, ...over })
const fail = (hours: number) => m(hours, { error: '429', performance: null, lcpMs: null, cls: null, images: null })
const pageWith = (samples: SpeedSample[]) => {
  const p: AuditPage = parsePage('<p>x</p>', URL_A, 200)
  attachSpeed([p], samples)
  return p
}
const speedIssues = (samples: SpeedSample[]) => findIssues([pageWith(samples)]).filter(i => ['speed_lcp', 'speed_cls', 'image_heavy'].includes(i.code))
const codes = (samples: SpeedSample[]) => speedIssues(samples).map(i => `${i.code}:${i.severity}`).sort()
const slow = (h: number, lcpMs = 6100) => m(h, { lcpMs })

describe('speed_lcp, speed_cls', () => {
  it('đúng ngưỡng thì không báo, trên ngưỡng thì báo đúng mức', () => {
    const two = (over: Partial<SpeedSample>) => codes([m(0, over), m(24, over)])
    expect(two({ lcpMs: 2500, cls: 0.1 })).toEqual([])
    expect(two({ lcpMs: 2501, cls: 0.11 })).toEqual(['speed_cls:medium', 'speed_lcp:medium'])
    expect(two({ lcpMs: 4000, cls: 0.25 })).toEqual(['speed_cls:medium', 'speed_lcp:medium'])
    expect(two({ lcpMs: 4001, cls: 0.26 })).toEqual(['speed_cls:high', 'speed_lcp:high'])
  })
  it('hai lần phải cách nhau ít nhất 12 giờ', () => {
    expect(codes([slow(0), slow(11.9)])).toEqual([])
    expect(codes([slow(0), slow(12)])).toEqual(['speed_lcp:high'])
  })
  it('một lần xấu, hoặc hai lần trái nhau, thì không báo', () => {
    expect(codes([slow(0)])).toEqual([])
    expect(codes([m(0), slow(24)])).toEqual([])
    expect(codes([slow(0), m(24)])).toEqual([])
  })
  it('mức lấy theo lần nhẹ hơn, thông báo là số đo thử kiểu Việt', () => {
    const [i] = speedIssues([slow(0, 3000), slow(24)])
    expect(i.severity).toBe('medium')
    expect(i.message).toMatch(/^Số đo thử/)
    expect(i.message).toContain('6,1 giây')
  })
  it('đo lỗi xen giữa bị bỏ qua; thiếu số, rỗng thì không báo', () => {
    expect(codes([slow(0), fail(24), slow(48)])).toEqual(['speed_lcp:high'])
    expect(codes([slow(0), fail(24)])).toEqual([])
    expect(codes([m(0, { lcpMs: null, cls: null, images: null }), slow(24)])).toEqual([])
    expect(codes([])).toEqual([])
  })
  it('trang lỗi không sinh lỗi tốc độ', () => {
    const p: AuditPage = emptyPage(URL_A, 404, null)
    attachSpeed([p], [slow(0), slow(24)])
    expect(findIssues([p]).map(i => i.code)).toEqual(['http_error'])
  })
})

describe('image_heavy', () => {
  const img = (bytes: number, name = 'a.jpg') => ({ url: `https://a.com/${name}`, bytes })
  it('đúng 100 KB thì không, hơn 1 byte thì báo kèm tên và số KB', () => {
    expect(codes([m(0, { images: [img(102400)] })])).toEqual([])
    const [i] = speedIssues([m(0, { images: [img(102401), img(300_000, '_next/image?url=%2Fanh%2Fbanner.png&w=640')] })])
    expect(i.severity).toBe('low')
    expect(i.message).toContain('banner.png (293 KB), a.jpg (101 KB)')
  })
  it('liệt kê tối đa 5 ảnh', () => {
    const [i] = speedIssues([m(0, { images: [1, 2, 3, 4, 5, 6, 7].map(n => img(200_000, `${n}.jpg`)) })])
    expect(i.message).toContain('và 2 ảnh khác')
  })
  it('theo lần đo thành công gần nhất', () => {
    expect(codes([m(0, { images: [img(200_000)] }), m(24)])).toEqual([])
    expect(codes([m(0, { images: [img(200_000)] }), fail(24)])).toEqual(['image_heavy:low'])
  })
})

describe('đã sửa', () => {
  const row = (code: string): TrackRow => ({
    code, path: '/trang', url: URL_A, severity: 'medium', message: '', current: null, status: 'open', firstSeen: at(30), lastSeen: at(30),
    fixedAt: null, reopenedAt: null, reopenCount: 0, unseenScans: 0, fixedVia: null, overrideId: null,
  })
  const status = (code: string, samples: SpeedSample[]) => {
    const p = pageWith(samples)
    const paths = new Set(['/trang'])
    return diffIssues([row(code)], findIssues([p]), { okPaths: paths, allPaths: paths, siteChecked: true, speed: speedObserved([p]) }, at(200))
      .rows.find(r => r.code === code)?.status
  }
  it('một lần tốt không đóng; hai lần tốt cách 12 giờ thì đóng', () => {
    for (const code of ['speed_lcp', 'speed_cls']) {
      const bad = [m(0, { lcpMs: 6000, cls: 0.5 }), m(24, { lcpMs: 6000, cls: 0.5 })]
      expect(status(code, [...bad, m(48)])).toBe('open')
      expect(status(code, [...bad, m(48), m(59)])).toBe('open')
      expect(status(code, [...bad, m(48), m(72)])).toBe('fixed')
      expect(status(code, [...bad, m(48), fail(72)])).toBe('open')
    }
  })
  it('lần mới nhất phải sau lần thấy lỗi', () => {
    expect(status('speed_lcp', [m(0), m(24)])).toBe('open')
  })
  it('thiếu số, không có số đo thì giữ nguyên', () => {
    expect(status('speed_lcp', [])).toBe('open')
    expect(status('speed_lcp', [m(48, { lcpMs: null }), m(72, { lcpMs: null })])).toBe('open')
    expect(status('image_heavy', [m(48, { images: null })])).toBe('open')
  })
  it('image_heavy: một lần đo mới không còn ảnh nặng là đóng', () => {
    expect(status('image_heavy', [m(24)])).toBe('open')
    expect(status('image_heavy', [fail(48)])).toBe('open')
    expect(status('image_heavy', [m(48)])).toBe('fixed')
  })
})

describe('speedState: chọn ngày đo lại', () => {
  const s = (...samples: SpeedSample[]) => speedState(samples)
  it('chưa đo hoặc đạt ổn định thì không vượt, không đo sớm', () => {
    expect(s()).toMatchObject({ over: false, retestSoon: false })
    expect(s(m(0), m(24))).toMatchObject({ over: false, retestSoon: false })
  })
  it('vượt chưa xác nhận, trái nhau, đo lỗi thì đo lại sớm', () => {
    expect(s(slow(0))).toMatchObject({ over: true, unconfirmed: true, retestSoon: true })
    expect(s(slow(0), m(24))).toMatchObject({ over: true, mixed: true, retestSoon: true })
    expect(s(slow(0), m(2))).toMatchObject({ over: true, mixed: true, retestSoon: true })
    expect(s(m(0), fail(24))).toMatchObject({ over: false, lastFailed: true, retestSoon: true })
  })
  it('đã xác nhận, hoặc chỉ ảnh nặng: đang vượt nhưng chu kỳ 7 ngày', () => {
    expect(s(slow(0), slow(24))).toMatchObject({ over: true, retestSoon: false })
    expect(s(m(0, { images: [{ url: 'x', bytes: 200_000 }] }))).toMatchObject({ over: true, retestSoon: false })
  })
})

describe('đọc seo_speed', () => {
  const db = (speed: { data: unknown; error: { message: string; code?: string } | null }, writes: unknown[] = []) => ({
    from(table: string) {
      const result = table === 'seo_speed' ? speed : { data: [], error: null }
      const q = {
        select: () => q, eq: () => q, order: () => q, range: () => q,
        upsert: (rows: unknown[]) => { writes.push(...rows); return Promise.resolve({ error: null }) },
        then: (ok: (v: unknown) => unknown) => Promise.resolve(result).then(ok),
      }
      return q
    },
  }) as unknown as SupabaseClient

  it('số dạng chuỗi đổi ra số, thiếu vẫn là null, jsonb sai dạng bị bỏ', async () => {
    const data = [{ site: 'a.com', url: URL_A, tested_at: at(0), performance: null, lcp_ms: 0, cls: '0.30', images: 'sai', tips: null, field: null, error: null }]
    const out = await loadSpeedFacts(db({ data, error: null }))
    expect(out.get('a.com')![0]).toMatchObject({ performance: null, lcpMs: 0, cls: 0.3, images: null, tips: [], field: null })
  })
  it('đọc fcp_ms, tbt_ms; dòng cũ để trống hai cột thì là null, không phải 0', async () => {
    const row = { site: 'a.com', url: URL_A, tested_at: at(0), performance: 80, lcp_ms: 2000, cls: 0, images: [], tips: [], field: null, error: null }
    const data = [{ ...row, fcp_ms: '1500', tbt_ms: 0 }, { ...row, fcp_ms: null, tbt_ms: null }, row]
    const list = (await loadSpeedFacts(db({ data, error: null }))).get('a.com')!
    expect(list.map(s => [s.fcpMs, s.tbtMs])).toEqual([[1500, 0], [null, null], [null, null]])
  })
  it('chưa áp migration thì vẫn ghi nhận lượt quét', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const writes: unknown[] = []
    const sb = db({ data: null, error: { message: 'relation "seo_speed" does not exist', code: '42P01' } }, writes)
    const done = await recordTracking(sb, 'a.com', { pages: [parsePage('<p>x</p>', URL_A, 200)], site: null }, at(0))
    expect(done?.changed).toBe(writes.length)
    expect(writes.length).toBeGreaterThan(0)
    log.mockRestore()
  })
})
