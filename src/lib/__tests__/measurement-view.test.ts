import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { MeasurementView } from '../../components/tasks'
import type { Measurement, Metrics } from '../tasks/measure'

const html = (m: Measurement, doneOn = '2026-12-05', dataEnd = '2026-12-02', mock = true) =>
  renderToStaticMarkup(createElement(MeasurementView, { m, doneOn, dataEnd, mock })).replace(/<!-- -->/g, '')

const sum = { clicks: 100, impressions: 3000, ctr: 0.03, position: 10, days: 10 }
const metrics: Metrics = { before: sum, after: sum, clicksPct: 0, impressionsPct: 0, ctrPct: 0, positionDelta: 0 }

describe('MeasurementView giải thích độ trễ dữ liệu', () => {
  it('đang đo: nêu ngày sửa, dữ liệu mới nhất, độ trễ GSC và ngày dự kiến thật (không chỉ "còn 7 ngày")', () => {
    const out = html({ kind: 'pending', daysUntilInterim: 7 })
    expect(out).toContain('Đang đo')
    expect(out).toContain('Cần thêm 7 ngày có dữ liệu sau ngày sửa (05/12/2026)')
    expect(out).toContain('Dữ liệu mới nhất hiện đến 02/12/2026')
    expect(out).toContain('trễ khoảng 3 ngày')
    expect(out).toContain('từ khoảng 15/12/2026')   // 05/12 + 7 ngày dữ liệu + 3 ngày trễ
  })
  it('số liệu tạm: nhãn Tạm thời và ngày dự kiến có kết luận (28 ngày dữ liệu + trễ)', () => {
    const out = html({ kind: 'interim', windowDays: 10, daysUntilFinal: 18, verdict: 'neutral', metrics }, '2026-11-20', '2026-11-30')
    expect(out).toContain('Tạm thời')
    expect(out).toContain('cần thêm 18 ngày có dữ liệu')
    expect(out).toContain('từ khoảng 21/12/2026')   // 20/11 + 28 + 3
  })
  it('luôn có lưu ý không chứng minh nhân quả; nêu khi là dữ liệu mô phỏng', () => {
    const out = html({ kind: 'final', windowDays: 28, verdict: 'better', metrics })
    expect(out).toContain('không chứng minh nhân quả')
    expect(out).toContain('Dữ liệu đang xem là mô phỏng')
    expect(html({ kind: 'final', windowDays: 28, verdict: 'better', metrics }, '2026-10-20', '2026-12-01', false)).not.toContain('mô phỏng')
  })
})
