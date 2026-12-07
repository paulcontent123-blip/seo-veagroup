import { describe, expect, it } from 'vitest'
import { alertKey, parseSeen, unseenAlerts } from '../seen-alerts'

const a = { id: '1', severity: 'high' }
const b = { id: '2', severity: 'critical' }

describe('cảnh báo chưa xem', () => {
  it('chưa xem gì thì đếm hết; đã xem thì không đếm; cảnh báo mới vẫn đếm', () => {
    expect(unseenAlerts([a, b], parseSeen(null))).toHaveLength(2)
    expect(unseenAlerts([a, b], parseSeen(JSON.stringify([alertKey(a), alertKey(b)])))).toEqual([])
    expect(unseenAlerts([a, b], parseSeen(JSON.stringify([alertKey(a)])))).toEqual([b])
  })
  it('tăng mức độ thì báo lại', () => {
    const seen = parseSeen(JSON.stringify([alertKey(a)]))
    expect(unseenAlerts([{ id: '1', severity: 'critical' }], seen)).toHaveLength(1)
  })
  it('dữ liệu lưu bị hỏng không làm lỗi giao diện', () => {
    for (const raw of ['{', '"x"', '{"a":1}', '[1,2]']) expect(unseenAlerts([a], parseSeen(raw))).toEqual([a])
  })
})
