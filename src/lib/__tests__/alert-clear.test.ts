import { describe, expect, it } from 'vitest'
import { addDays } from '../dates'
import { canClear } from '../rules/alerts'
import type { GscDay, UptimeCheck } from '../types'

const checks = (...list: [boolean, number | null][]): UptimeCheck[] => list.map(([ok, responseMs], i) => ({
  hostname: 'a.com', checkedAt: `2026-12-14T0${i}:00:00Z`, statusCode: ok ? 200 : 503, ok, responseMs,
}))
const END = '2026-12-11'
const days = (count: number, impressions: number): GscDay[] => Array.from({ length: count }, (_, i) => ({
  hostname: 'a.com', date: addDays(END, -i), clicks: 1, impressions, ctr: 0, position: 5,
}))
const clear = (type: string, o: { gsc?: GscDay[]; uptime?: UptimeCheck[] }) =>
  canClear({ gsc: o.gsc ?? [], uptime: o.uptime ?? [], dataEnd: END })('a.com', type)

describe('chỉ đóng cảnh báo khi đủ số liệu', () => {
  it('web chậm: không đo hoặc đo quá ít thì chưa kết luận', () => {
    expect(clear('slow_response', {})).toBe(false)
    expect(clear('slow_response', { uptime: checks([true, 100], [true, 100]) })).toBe(false)
    expect(clear('slow_response', { uptime: checks([true, 100], [true, 100], [true, 100]) })).toBe(true)
  })
  it('web sập: sập liên tục hoặc không đo thì giữ, lần đo mới nhất truy cập được mới đóng', () => {
    expect(clear('site_down', {})).toBe(false)
    expect(clear('site_down', { uptime: checks([false, null], [false, null], [false, null]) })).toBe(false)
    expect(clear('site_down', { uptime: checks([false, null], [true, 100]) })).toBe(true)
  })
  it('GSC: thiếu ngày hoặc quá ít lượt hiển thị thì chưa kết luận', () => {
    expect(clear('click_drop', { gsc: days(13, 50) })).toBe(false)
    expect(clear('click_drop', { gsc: days(14, 50) })).toBe(true)
    expect(clear('position_drop', { gsc: days(14, 5) })).toBe(false)
    expect(clear('position_drop', { gsc: days(14, 50) })).toBe(true)
  })
})
