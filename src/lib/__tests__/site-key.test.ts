import { describe, expect, it } from 'vitest'
import { FIXABLE_SITES, isFixableSite, pathAllowed } from '../seo/fixes'
import { checkSiteKey, siteKeyFor } from '../seo/site-key'

const MASTER = 'khoa-goc-du-dai-16-ky-tu'

describe('khóa riêng theo web', () => {
  it('khóa của web nào chỉ mở được web đó', () => {
    const k = siteKeyFor(MASTER, 'suaembe.com')
    expect(checkSiteKey(MASTER, 'suaembe.com', k)).toBe(true)
    expect(checkSiteKey(MASTER, 'nothue.com', k)).toBe(false)
    expect(checkSiteKey(MASTER, 'demo', k)).toBe(false)
  })
  it('web thật không dùng được khóa gốc', () => {
    expect(checkSiteKey(MASTER, 'suaembe.com', MASTER)).toBe(false)
  })
  it('web mẫu vẫn dùng khóa gốc như phần 1', () => {
    expect(checkSiteKey(MASTER, 'demo', MASTER)).toBe(true)
    expect(checkSiteKey(MASTER, 'demo', 'sai')).toBe(false)
  })
  it('thiếu hoặc ngắn khóa gốc thì từ chối hết', () => {
    expect(checkSiteKey(undefined, 'demo', '')).toBe(false)
    expect(checkSiteKey('ngan', 'demo', 'ngan')).toBe(false)
    expect(checkSiteKey(MASTER, 'suaembe.com', '')).toBe(false)
  })
  it('đổi khóa gốc thì khóa cũ hết hiệu lực', () => {
    expect(checkSiteKey('khoa-goc-moi-du-16-ky-tu', 'suaembe.com', siteKeyFor(MASTER, 'suaembe.com'))).toBe(false)
  })
})

describe('web và đường dẫn được sửa', () => {
  it('chỉ web trong danh sách', () => {
    expect(FIXABLE_SITES).toEqual(['demo', 'suaembe.com', 'xemtarot.com.vn', 'bookingkoc.com.vn'])
    expect(isFixableSite('suaembe.com')).toBe(true)
    expect(isFixableSite('nothue.com')).toBe(false)
  })
  it('khóa xemtarot không mở được bookingkoc và ngược lại', () => {
    const k = siteKeyFor(MASTER, 'xemtarot.com.vn')
    expect(checkSiteKey(MASTER, 'xemtarot.com.vn', k)).toBe(true)
    expect(checkSiteKey(MASTER, 'bookingkoc.com.vn', k)).toBe(false)
    expect(pathAllowed('xemtarot.com.vn', '/blog/bai-viet-1')).toBe(true)
    expect(isFixableSite('bookingkoc.com.vn')).toBe(true)
    expect(pathAllowed('bookingkoc.com.vn', '/agency-booking-koc-la-gi/')).toBe(true)
    expect(isFixableSite('nothue.com')).toBe(false)
  })
  it('đường dẫn web mẫu như cũ', () => {
    expect(pathAllowed('demo', '/demo-site/san-pham')).toBe(true)
    expect(pathAllowed('demo', '/tin-tuc')).toBe(false)
  })
  it('đường dẫn web thật', () => {
    expect(pathAllowed('suaembe.com', '/')).toBe(true)
    expect(pathAllowed('suaembe.com', '/tin-tuc/bai-viet-1')).toBe(true)
    expect(pathAllowed('suaembe.com', 'tin-tuc')).toBe(false)
    expect(pathAllowed('suaembe.com', '/a/../b')).toBe(false)
    expect(pathAllowed('suaembe.com', '/a?x=1')).toBe(false)
    expect(pathAllowed('suaembe.com', '/' + 'a'.repeat(250))).toBe(false)
    expect(pathAllowed('nothue.com', '/')).toBe(false)
  })
})
