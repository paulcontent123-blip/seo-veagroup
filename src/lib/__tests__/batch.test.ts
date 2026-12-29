import { describe, expect, it } from 'vitest'
import { BATCH_CAP, planBatch } from '../seo/batch'

const iss = (code: string, path: string, current: string | null = null) => ({ code, path, current }) as Parameters<typeof planBatch>[1][number]
const SITE = 'xemtarot.com.vn'

describe('planBatch', () => {
  it('lấy các trang cùng loại lỗi, bỏ trang trùng', () => {
    const p = planBatch(SITE, [iss('og_missing', '/a'), iss('og_missing', '/b'), iss('og_missing', '/a'), iss('canonical_missing', '/c')], [], 'og_missing')!
    expect(p.field).toBe('share')
    expect(p.items.map(i => i.path)).toEqual(['/a', '/b'])
    expect(p).toMatchObject({ remaining: 0, total: 2 })
  })
  it('bỏ trang đã có bản sửa cùng trường nhưng không bỏ vì trường khác', () => {
    const issues = [iss('og_missing', '/a'), iss('og_missing', '/b')]
    expect(planBatch(SITE, issues, [{ path: '/a', field: 'share' }], 'og_missing')!.items.map(i => i.path)).toEqual(['/b'])
    expect(planBatch(SITE, issues, [{ path: '/a', field: 'canonical' }], 'og_missing')!.items).toHaveLength(2)
  })
  it('các mã canonical khác nhau cùng một trường: trang đã sửa canonical thì mã khác không sửa lại', () => {
    const p = planBatch(SITE, [iss('canonical_not_self', '/a'), iss('canonical_not_self', '/b')], [{ path: '/a', field: 'canonical' }], 'canonical_not_self')!
    expect(p.items.map(i => i.path)).toEqual(['/b'])
  })
  it(`tối đa ${BATCH_CAP} trang mỗi đợt, báo số còn lại`, () => {
    const issues = Array.from({ length: 30 }, (_, n) => iss('og_missing', `/p${n}`))
    const p = planBatch(SITE, issues, [], 'og_missing')!
    expect(p.items).toHaveLength(BATCH_CAP)
    expect(p).toMatchObject({ remaining: 5, total: 30 })
    expect(planBatch(SITE, issues, [], 'og_missing', 10)!.items).toHaveLength(10)
  })
  it('giữ giá trị gốc để hoàn tác biết trước đó là gì', () => {
    expect(planBatch(SITE, [iss('canonical_not_self', '/a', 'https://x.vn/khac')], [], 'canonical_not_self')!.items[0]).toEqual({ path: '/a', original: 'https://x.vn/khac' })
  })
  it('lỗi tiêu đề, mô tả hoặc lỗi không sửa được thì không làm hàng loạt', () => {
    expect(planBatch(SITE, [iss('desc_missing', '/a')], [], 'desc_missing')).toBeNull()
    expect(planBatch(SITE, [iss('h1_missing', '/a')], [], 'h1_missing')).toBeNull()
  })
  it('trang trùng nội dung: bỏ khỏi đợt sửa canonical, không tính vào tổng, vẫn sửa trang khác', () => {
    const issues = [iss('canonical_to_home', '/a'), iss('canonical_to_home', '/b'), iss('content_duplicate', '/a')]
    const p = planBatch(SITE, issues, [], 'canonical_to_home')!
    expect(p.items.map(i => i.path)).toEqual(['/b'])
    expect(p).toMatchObject({ remaining: 0, total: 1 })
    expect(planBatch(SITE, [iss('canonical_missing', '/a'), iss('content_duplicate', '/a')], [], 'canonical_missing')).toMatchObject({ items: [], total: 0 })
  })
  it('trang trùng nội dung vẫn được sửa thẻ chia sẻ hàng loạt', () => {
    const p = planBatch(SITE, [iss('og_missing', '/a'), iss('content_duplicate', '/a')], [], 'og_missing')!
    expect(p.items.map(i => i.path)).toEqual(['/a'])
  })
  it('bỏ đường dẫn không hợp lệ và web chưa cài gói', () => {
    expect(planBatch(SITE, [iss('og_missing', '/a?x=1'), iss('og_missing', '/ok')], [], 'og_missing')!.items.map(i => i.path)).toEqual(['/ok'])
    expect(planBatch('nothue.com', [iss('og_missing', '/a')], [], 'og_missing')!.items).toEqual([])
  })
})
