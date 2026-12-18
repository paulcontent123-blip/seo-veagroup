import { describe, expect, it } from 'vitest'
import { DEMO_PAGES, demoMetadata } from '../../app/demo-site/content'
import { FIX_VALUE, fixFieldOf, fixModeOf, fixPreview } from '../seo/fixes'

const page = (slug: string) => DEMO_PAGES.find(p => p.slug === slug)!
const meta = (slug: string, over = {}) => demoMetadata(page(slug), 'https://w.vn', over)

describe('sửa lỗi index trên web giả', () => {
  it('mỗi lỗi cố ý được sửa đúng bằng bản sửa tương ứng', () => {
    expect(meta('khuyen-mai').robots).toEqual({ index: false, follow: true })
    expect(meta('khuyen-mai', { robots: 'index' }).robots).toEqual({ index: true, follow: true })
    expect(meta('tin-tuc').robots).toMatchObject({ nosnippet: true })
    expect(meta('tin-tuc', { robots: 'index' }).robots).toEqual({ index: true, follow: true })
    expect(meta('doi-tac').alternates).toEqual({ canonical: 'https://example.com/doi-tac' })
    expect(meta('doi-tac', { canonical: 'self' }).alternates).toEqual({ canonical: 'https://w.vn/demo-site/doi-tac' })
    expect(meta('huong-dan').alternates).toBeUndefined()
    expect(meta('huong-dan', { canonical: 'self' }).alternates).toEqual({ canonical: 'https://w.vn/demo-site/huong-dan' })
    expect(meta('gioi-thieu').openGraph).toBeUndefined()
    expect(meta('gioi-thieu', { share: 'auto' }).openGraph).toMatchObject({ title: page('gioi-thieu').title, images: ['https://w.vn/favicon.ico'] })
  })
  it('chỉ lỗi sửa an toàn mới có nút; giá trị luôn theo hướng mở cho Google', () => {
    expect(['noindex', 'canonical_missing', 'og_missing'].map(fixFieldOf)).toEqual(['robots', 'canonical', 'share'])
    expect(['server_error', 'ssl_invalid', 'title_missing', 'khong-co'].map(fixFieldOf)).toEqual([null, null, null, null])
    expect(FIX_VALUE).toEqual({ canonical: 'self', robots: 'index', share: 'auto' })
    expect(fixPreview({ code: 'noindex', url: 'https://w.vn/a', current: 'noindex, follow' }, 't')).toMatchObject({ before: 'noindex, follow' })
    expect(fixPreview({ code: 'h1_missing', url: 'https://w.vn/a', current: null }, 't')).toBeNull()
  })
})

describe('fixModeOf (thay đổi 016)', () => {
  it('web đã cài gói: lỗi bấm Sửa, lỗi nhập nội dung, lỗi không sửa được', () => {
    expect(fixModeOf('xemtarot.com.vn', 'og_missing')).toBe('click')
    expect(fixModeOf('xemtarot.com.vn', 'noindex')).toBe('click')
    expect(fixModeOf('suaembe.com', 'canonical_missing')).toBe('click')
    expect(fixModeOf('xemtarot.com.vn', 'title_length')).toBe('input')
    expect(fixModeOf('xemtarot.com.vn', 'desc_missing')).toBe('input')
    expect(fixModeOf('xemtarot.com.vn', 'h1_missing')).toBeNull()
    expect(fixModeOf('xemtarot.com.vn', 'host_duplicate')).toBeNull()
  })
  it('web chưa cài gói hoặc web mẫu thì không có cờ', () => {
    expect(fixModeOf('bookingkoc.com.vn', 'og_missing')).toBeNull()
    expect(fixModeOf('nothue.com', 'desc_missing')).toBeNull()
    expect(fixModeOf('demo', 'og_missing')).toBeNull()
  })
})
