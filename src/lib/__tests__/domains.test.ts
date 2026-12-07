import { describe, expect, it } from 'vitest'
import { normalizeGscUrl, normalizeHostname } from '../domains/validate'
import { generateGscDaily, mockPropertyOf } from '../mock/generator'

describe('normalizeHostname', () => {
  it('chuẩn hóa: bỏ giao thức, đường dẫn, www, chữ hoa, dấu chấm cuối', () => {
    for (const s of ['TenMien.com', ' https://www.tenmien.com/trang?a=1 ', 'http://tenmien.com.', 'www.tenmien.com']) {
      expect(normalizeHostname(s), s).toEqual({ value: 'tenmien.com' })
    }
    expect(normalizeHostname('shop.ten-mien.com.vn')).toEqual({ value: 'shop.ten-mien.com.vn' })
    expect(normalizeHostname('xn--tn-mn-xyz.vn')).toEqual({ value: 'xn--tn-mn-xyz.vn' })
  })
  it('từ chối IP, localhost, tên nội bộ, userinfo, cổng, ký tự lạ', () => {
    for (const s of ['', '127.0.0.1', '169.254.169.254', 'localhost', 'may.local', 'db.internal', 'a@b.com', 'a.com:8080', 'ten mien.com', 'tenmien', '-a.com', 'a..com', 'tênmiền.vn']) {
      expect(normalizeHostname(s), s).toHaveProperty('error')
    }
  })
})

describe('normalizeGscUrl', () => {
  it('trống → domain property', () => expect(normalizeGscUrl('', 'a.com')).toEqual({ value: 'sc-domain:a.com' }))
  it('chấp nhận sc-domain và URL https đúng tên miền', () => {
    expect(normalizeGscUrl('sc-domain:A.com', 'a.com')).toEqual({ value: 'sc-domain:a.com' })
    expect(normalizeGscUrl('https://www.a.com', 'a.com')).toEqual({ value: 'https://www.a.com/' })
  })
  it('từ chối property của tên miền khác hoặc không phải https', () => {
    for (const s of ['sc-domain:b.com', 'https://b.com/', 'http://a.com/', 'abc']) expect(normalizeGscUrl(s, 'a.com'), s).toHaveProperty('error')
  })
})

describe('domain mới không được sinh số mô phỏng', () => {
  it('chỉ domain trong danh mục gốc mới có số mock', () => {
    expect(generateGscDaily('domain-moi-them.com', '2026-11-01', '2026-11-30', '2026-11-30')).toEqual([])
    expect(mockPropertyOf('domain-moi-them.com')).toBeNull()
    expect(generateGscDaily('nothue.com', '2026-11-30', '2026-11-30', '2026-11-30')).toHaveLength(1)
  })
})
