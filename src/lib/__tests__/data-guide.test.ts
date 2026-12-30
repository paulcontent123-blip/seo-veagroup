import { describe, expect, it } from 'vitest'
import { dataGuides, pickDataGuides } from '../audit/data-guide'

describe('chọn hướng dẫn kết nối số liệu', () => {
  it('web đủ số thì không có hướng dẫn, kể cả khi property chưa được ghi lại', () => {
    expect(pickDataGuides('connected', false)).toEqual([])
    expect(pickDataGuides('connected', true)).toEqual([])
  })

  it('chỉ thiếu GA4', () => {
    expect(pickDataGuides('gsc', false)).toEqual(['ga4'])
    expect(pickDataGuides('gsc', true)).toEqual(['ga4'])
  })

  it('thiếu Search Console: phân biệt chưa có quyền với chưa có số', () => {
    expect(pickDataGuides('ga4', true)).toEqual(['gsc_access'])
    expect(pickDataGuides('ga4', false)).toEqual(['gsc_empty'])
  })

  it('thiếu cả hai', () => {
    expect(pickDataGuides('none', true)).toEqual(['gsc_access', 'ga4'])
    expect(pickDataGuides('none', false)).toEqual(['gsc_empty', 'ga4'])
  })
})

describe('nội dung hướng dẫn', () => {
  const email = 'seo@du-an.iam.gserviceaccount.com'
  const text = (isAdmin: boolean, serviceEmail: string | null) =>
    JSON.stringify(dataGuides(['gsc_access', 'gsc_empty', 'ga4'], { site: 'a.com', isAdmin, serviceEmail }))

  it('Admin thấy email service account', () => {
    expect(text(true, email)).toContain(email)
  })

  it('không phải Admin thì không lộ email, dù được truyền vào', () => {
    expect(text(false, email)).not.toContain(email)
    expect(text(false, email)).toContain('xin quản trị viên')
  })

  it('Admin chưa lưu khóa thì được chỉ chỗ lưu', () => {
    expect(text(true, null)).toContain('Kết nối →')
  })
})
