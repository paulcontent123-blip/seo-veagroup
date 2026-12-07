import { describe, expect, it } from 'vitest'
import { auditItems, enrichInsight } from '../seo/insight'
import { parsePage } from '../seo/parse'

const page = (path: string, title: string) => parsePage(`<title>${title}</title><h1>x</h1>`, `https://a.com${path}`, 200)
const pages = [page('/1', 'Tiêu đề dùng chung cho mọi trang'), page('/2', 'Tiêu đề dùng chung cho mọi trang')]
const base = { summary: ['A chưa có dữ liệu.'], items: [{ kind: 'tip' as const, text: 'Gợi ý chung theo ngành' }] }

describe('nhận xét từ SEO Audit', () => {
  it('nặng và phổ biến trước, nêu số trang và cách sửa, tối đa 4 mục', () => {
    const items = auditItems(pages)
    expect(items[0]).toEqual({ kind: 'warning', text: 'Trùng tiêu đề: 2/2 trang đã quét. Đặt tiêu đề riêng, mô tả đúng nội dung của từng trang.' })
    expect(items.length).toBeLessThanOrEqual(4)
  })
  it('chưa có số GSC: bỏ gợi ý chung, chỉ cách cấp quyền', () => {
    const out = enrichInsight(base, { hasData: false, pages, serviceEmail: 'x@p.iam.gserviceaccount.com' })
    expect(out.items.some(i => i.text === 'Gợi ý chung theo ngành')).toBe(false)
    expect(out.items.some(i => i.text.includes('x@p.iam.gserviceaccount.com'))).toBe(true)
    expect(out.summary.at(-1)).toContain('đã quét 2 trang')
  })
  it('không phải Admin thì không lộ email service account', () => {
    const out = enrichInsight(base, { hasData: false, pages: [], serviceEmail: null })
    expect(out.items.map(i => i.text).join(' ')).not.toContain('@')
    expect(out.items[0].text).toContain('Chưa có kết quả quét')
  })
  it('có số GSC: giữ nhận xét từ số liệu, cảnh báo đứng đầu', () => {
    const withData = { summary: ['A nhận 10 clicks.'], items: [{ kind: 'tip' as const, text: 'từ khóa' }, { kind: 'warning' as const, text: 'tụt hạng' }] }
    const out = enrichInsight(withData, { hasData: true, pages, serviceEmail: null })
    expect(out.items[0].text).toBe('tụt hạng')
    expect(out.items.at(-1)!.text).toBe('từ khóa')
  })
})
