import { describe, expect, it } from 'vitest'
import { hideMockForUnreachable, unreachableIds, onlyListed } from '../visibility'

describe('ẩn số mô phỏng của web không truy cập được', () => {
  const checks = [
    { domain_id: 'a', ok: false, checked_at: '2026-12-05T00:00:00Z' },
    { domain_id: 'a', ok: true, checked_at: '2026-12-06T00:00:00Z' },   // mới nhất sống
    { domain_id: 'b', ok: false, checked_at: '2026-12-06T00:00:00Z' },
    { domain_id: 'b', ok: true, checked_at: '2026-12-01T00:00:00Z' },
  ]
  it('chỉ tính lần kiểm tra mới nhất', () => expect([...unreachableIds(checks)]).toEqual(['b']))
  it('bỏ số mock của web chết, giữ số thật, giữ web chưa từng kiểm tra', () => {
    const rows = [
      { domain_id: 'b', source: 'mock' }, { domain_id: 'b', source: 'gsc' },
      { domain_id: 'a', source: 'mock' }, { domain_id: 'c', source: 'mock' },
    ]
    expect(hideMockForUnreachable(rows, unreachableIds(checks))).toEqual(rows.slice(1))
  })
})

describe('domain đã lưu trữ', () => {
  it('số liệu và cảnh báo của nó bị loại', () => {
    const rows = [{ domain_id: 'a' }, { domain_id: 'cu' }]
    expect(onlyListed(rows, new Map([['a', 'a.com']]))).toEqual([{ domain_id: 'a' }])
  })
})
