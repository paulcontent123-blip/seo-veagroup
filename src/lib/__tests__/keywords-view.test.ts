import { describe, expect, it } from 'vitest'
import { hourlyBars, rankMoves, rankRows, splitByPage } from '../keywords/view'

const q = (query: string, date: string, position: number, impressions = 50) =>
  ({ hostname: 'a.com', date, query, clicks: 1, impressions, ctr: 0.02, position })

describe('thứ hạng từ khóa', () => {
  const rows = rankRows([
    q('tăng', '2026-12-01', 12), q('tăng', '2026-12-08', 7),
    q('giảm', '2026-12-01', 3), q('giảm', '2026-12-08', 18),
    q('mới', '2026-12-08', 4), q('ít', '2026-12-08', 1, 2),
  ], '2026-12-10')

  it('dương là tăng hạng; từ khóa mới không có chênh lệch; quá ít lượt hiển thị bị bỏ', () => {
    expect(Object.fromEntries(rows.map(r => [r.query, r.delta]))).toEqual({ tăng: 5, giảm: -15, mới: null })
    expect(rankMoves(rows).up.map(r => r.query)).toEqual(['tăng'])
    expect(rankMoves(rows).down.map(r => r.query)).toEqual(['giảm'])
  })
  it('chia theo top 10', () => {
    expect(splitByPage(rows).beyond.map(r => r.query)).toEqual(['giảm'])
    expect(splitByPage(rows).top).toHaveLength(2)
  })
})

describe('uptime 24 giờ', () => {
  const now = Date.parse('2026-12-10T12:00:00Z')
  const c = (hoursAgo: number, ok: boolean, ms: number | null) =>
    ({ hostname: 'a.com', checkedAt: new Date(now - hoursAgo * 3_600_000 - 1000).toISOString(), statusCode: ok ? 200 : 500, ok, responseMs: ms })

  it('xếp đúng ô, giờ không đo để trống, có lần lỗi thì ô đỏ', () => {
    const bars = hourlyBars([c(0, true, 100), c(2, true, 1000), c(2, false, null), c(5, true, 900), c(30, true, 1)], now)
    expect(bars).toHaveLength(24)
    expect(bars[23].speed).toBe('ok')
    expect(bars[21].speed).toBe('bad')
    expect(bars[18].speed).toBe('warn')
    expect(bars.filter(b => b.speed)).toHaveLength(3)
  })
})
