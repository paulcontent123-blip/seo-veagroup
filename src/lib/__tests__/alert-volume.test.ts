import { describe, expect, it } from 'vitest'
import { addDays, eachDay } from '../dates'
import { evaluateAlerts } from '../rules/alerts'

const END = '2026-12-01'
// 14 ngày: 7 ngày trước và 7 ngày gần nhất, mỗi bên một bộ số cố định mỗi ngày
function run(prev: { clicks: number; impressions: number; position: number }, cur: typeof prev) {
  const gsc = eachDay(addDays(END, -13), END).map(date => ({ hostname: 'a.com', date, ctr: 0, ...(date > addDays(END, -7) ? cur : prev) }))
  return evaluateAlerts({ hostnames: ['a.com'], gsc, uptime: [], dataEnd: END }).map(a => a.type)
}

describe('cảnh báo cần đủ lượng dữ liệu', () => {
  it('web rất ít clicks: giảm 100% cũng không báo', () => {
    expect(run({ clicks: 1, impressions: 5, position: 5 }, { clicks: 0, impressions: 5, position: 5 })).toEqual([])
  })
  it('đủ 20 clicks ở kỳ trước thì báo như cũ', () => {
    expect(run({ clicks: 3, impressions: 100, position: 5 }, { clicks: 1, impressions: 100, position: 5 })).toContain('click_drop')
  })
  it('tụt hạng chỉ báo khi cả hai kỳ đủ lượt hiển thị', () => {
    expect(run({ clicks: 0, impressions: 5, position: 3 }, { clicks: 0, impressions: 5, position: 30 })).toEqual([])
    expect(run({ clicks: 0, impressions: 20, position: 3 }, { clicks: 0, impressions: 20, position: 9 })).toContain('position_drop')
  })
})
