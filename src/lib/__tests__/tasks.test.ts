import { describe, expect, it } from 'vitest'
import { addDays, eachDay } from '../dates'
import { keywordDiff } from '../tasks/keyword-diff'
import { measureImpact } from '../tasks/measure'
import { canTransition, isOverdue, resolveDoneOn } from '../tasks/status'
import type { GscQueryRow } from '../types'

const END = '2026-12-01'
// dòng GSC giả: clicks/impressions/position theo hàm của ngày
const rows = (from: string, to: string, f: (d: string) => { clicks: number; impressions: number; position: number }) =>
  eachDay(from, to).map(date => ({ date, ...f(date) }))

describe('measureImpact', () => {
  const done = '2026-10-20'  // 42 ngày trước END
  const flat = () => ({ clicks: 100, impressions: 3000, position: 10 })

  it('dưới 7 ngày sau khi sửa → pending, còn đúng số ngày', () => {
    const m = measureImpact([], addDays(END, -3), END)
    expect(m).toEqual({ kind: 'pending', daysUntilInterim: 4 })
  })
  it('từ 7 đến 27 ngày → số liệu tạm, cửa sổ = số ngày đã có', () => {
    const d = addDays(END, -10)
    const m = measureImpact(rows(addDays(d, -10), END, date => ({ clicks: date > d ? 150 : 100, impressions: 3000, position: 10 })), d, END)
    expect(m.kind).toBe('interim')
    if (m.kind !== 'interim') return
    expect(m.windowDays).toBe(10)
    expect(m.daysUntilFinal).toBe(18)
    expect(m.verdict).toBe('better')
  })
  it('đủ 28 ngày: tốt lên khi clicks tăng trên 10%', () => {
    const m = measureImpact(rows(addDays(done, -28), END, date => ({ clicks: date > done ? 130 : 100, impressions: 3000, position: date > done ? 8 : 10 })), done, END)
    expect(m.kind).toBe('final')
    if (m.kind !== 'final') return
    expect(m.verdict).toBe('better')
    expect(m.metrics.clicksPct).toBeCloseTo(30, 5)
    expect(m.metrics.positionDelta).toBeCloseTo(-2, 5)   // âm = vị trí tốt lên
  })
  it('xấu đi khi giảm trên 10%; không đổi rõ rệt khi trong ±10%', () => {
    const mk = (after: number) => measureImpact(rows(addDays(done, -28), END, date => ({ clicks: date > done ? after : 100, impressions: 3000, position: 10 })), done, END)
    expect(mk(80)).toMatchObject({ kind: 'final', verdict: 'worse' })
    expect(mk(105)).toMatchObject({ kind: 'final', verdict: 'neutral' })
    expect(mk(90)).toMatchObject({ kind: 'final', verdict: 'neutral' })   // đúng ngưỡng −10% chưa tính là xấu đi
  })
  it('ngày sửa không thuộc cửa sổ nào', () => {
    const r = rows(addDays(done, -28), END, date => (date === done ? { clicks: 9999, impressions: 99999, position: 1 } : flat()))
    const m = measureImpact(r, done, END)
    expect(m.kind === 'final' && m.metrics.before.clicks).toBe(100 * 28)
  })
  it('lượng hiển thị thấp → insufficient', () => {
    const m = measureImpact(rows(addDays(done, -28), END, () => ({ clicks: 1, impressions: 10, position: 10 })), done, END)
    expect(m.kind).toBe('insufficient')
    if (m.kind === 'insufficient') expect(m.reason).toMatch(/quá thấp/)
  })
  it('thiếu ngày dữ liệu → insufficient, nêu số ngày thiếu', () => {
    const r = rows(addDays(done, -28), END, flat).filter((_, i) => i % 2 === 0)
    const m = measureImpact(r, done, END)
    expect(m.kind).toBe('insufficient')
    if (m.kind === 'insufficient') expect(m.reason).toMatch(/Thiếu dữ liệu/)
  })
  it('kỳ trước không có clicks → insufficient, không chia cho 0', () => {
    const m = measureImpact(rows(addDays(done, -28), END, date => ({ clicks: date > done ? 100 : 0, impressions: 3000, position: 10 })), done, END)
    expect(m.kind).toBe('insufficient')
  })
  it('vị trí gộp có trọng số theo impressions', () => {
    // sau: nửa số ngày vị trí 5 với 1000 impr, nửa vị trí 20 với 9000 impr → TB có trọng số = 18,5, không phải 12,5
    const r = rows(addDays(done, -28), END, date => {
      if (date <= done) return { clicks: 100, impressions: 5000, position: 10 }
      const i = eachDay(addDays(done, 1), date).length
      return i % 2 ? { clicks: 100, impressions: 1000, position: 5 } : { clicks: 100, impressions: 9000, position: 20 }
    })
    const m = measureImpact(r, done, END)
    expect(m.kind === 'final' && m.metrics.after.position).toBeCloseTo(18.5, 1)
  })
})

describe('keywordDiff', () => {
  const q = (date: string, query: string, clicks: number, position = 8): GscQueryRow =>
    ({ hostname: 'a.com', date, query, clicks, impressions: clicks * 20, ctr: 0.05, position })
  const cur = eachDay(addDays(END, -6), END), prev = eachDay(addDays(END, -13), addDays(END, -7))

  it('tách từ khóa rơi và tăng, sắp theo mức chênh', () => {
    const rs = [
      ...prev.map(d => q(d, 'rơi mạnh', 20)), ...cur.map(d => q(d, 'rơi mạnh', 5)),
      ...prev.map(d => q(d, 'rơi nhẹ', 10)), ...cur.map(d => q(d, 'rơi nhẹ', 8)),
      ...prev.map(d => q(d, 'tăng', 5)), ...cur.map(d => q(d, 'tăng', 12)),
    ]
    const r = keywordDiff(rs, END)
    expect(r.losers.map(m => m.query)).toEqual(['rơi mạnh', 'rơi nhẹ'])
    expect(r.gainers.map(m => m.query)).toEqual(['tăng'])
    expect(r.losers[0].clicksDelta).toBe((5 - 20) * 7)
  })
  it('từ khóa biến mất hoàn toàn vẫn tính là rơi; từ khóa mới tính là tăng', () => {
    const r = keywordDiff([...prev.map(d => q(d, 'biến mất', 10)), ...cur.map(d => q(d, 'mới', 10))], END)
    expect(r.losers[0]).toMatchObject({ query: 'biến mất', clicks: 0 })
    expect(r.gainers[0]).toMatchObject({ query: 'mới', prevClicks: 0, prevPosition: null })
  })
  it('bỏ qua chênh lệch quá nhỏ và tôn trọng giới hạn', () => {
    expect(keywordDiff([q(cur[0], 'x', 2)], END).gainers).toEqual([])
    const many = Array.from({ length: 10 }, (_, i) => cur.map(d => q(d, `k${i}`, 5 + i))).flat()
    expect(keywordDiff(many, END, 7, 3).gainers).toHaveLength(3)
  })
})

describe('trạng thái việc', () => {
  it('chuyển trạng thái hợp lệ', () => {
    expect(canTransition('open', 'in_progress')).toBe(true)
    expect(canTransition('in_progress', 'done')).toBe(true)
    expect(canTransition('done', 'in_progress')).toBe(true)
    expect(canTransition('done', 'cancelled')).toBe(false)
    expect(canTransition('cancelled', 'done')).toBe(false)
    expect(canTransition('open', 'open')).toBe(true)
  })
  it('quá hạn chỉ với việc đang làm có hạn đã qua', () => {
    expect(isOverdue({ status: 'open', dueDate: '2026-11-30' }, '2026-12-01')).toBe(true)
    expect(isOverdue({ status: 'in_progress', dueDate: '2026-12-01' }, '2026-12-01')).toBe(false)
    expect(isOverdue({ status: 'done', dueDate: '2026-11-01' }, '2026-12-01')).toBe(false)
    expect(isOverdue({ status: 'open', dueDate: null }, '2026-12-01')).toBe(false)
  })
  it('done_on: mặc định hôm nay, không tương lai, trạng thái khác thì null', () => {
    expect(resolveDoneOn('done', null, '2026-12-01')).toEqual({ doneOn: '2026-12-01' })
    expect(resolveDoneOn('done', '2026-11-20', '2026-12-01')).toEqual({ doneOn: '2026-11-20' })
    expect(resolveDoneOn('done', '2026-12-05', '2026-12-01')).toHaveProperty('error')
    expect(resolveDoneOn('done', 'abc', '2026-12-01')).toHaveProperty('error')
    expect(resolveDoneOn('open', '2026-11-20', '2026-12-01')).toEqual({ doneOn: null })
  })
})
