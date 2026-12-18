import { describe, expect, it, vi } from 'vitest'
import { checkInstalled, pushRevalidate, refreshEndpoint } from '../seo/site-link'

const ok = (headers: Record<string, string> = {}, status = 200) => vi.fn(async () => new Response(null, { status, headers })) as unknown as typeof fetch

describe('checkInstalled', () => {
  it('có header x-seo-crm: 1 thì đã cài', async () => {
    expect(await checkInstalled('xemtarot.com.vn', ok({ 'x-seo-crm': '1' }))).toBe(true)
  })
  it('thiếu header thì chưa cài', async () => {
    expect(await checkInstalled('xemtarot.com.vn', ok())).toBe(false)
  })
  it('không kết nối được thì null', async () => {
    expect(await checkInstalled('xemtarot.com.vn', vi.fn(async () => { throw new Error('x') }) as unknown as typeof fetch)).toBe(null)
  })
  it('chỉ nhận web trong danh sách, không nhận địa chỉ tùy ý', async () => {
    const f = ok({ 'x-seo-crm': '1' })
    expect(await checkInstalled('evil.com', f)).toBe(null)
    expect(await checkInstalled('demo', f)).toBe(null)
    expect(f).not.toHaveBeenCalled()
  })
})

describe('refreshEndpoint', () => {
  it('web WordPress dùng đường riêng, web Next.js dùng đường cũ', () => {
    expect(refreshEndpoint('bookingkoc.com.vn')).toBe('/wp-json/vea-seo/v1/purge')
    expect(refreshEndpoint('xemtarot.com.vn')).toBe('/api/seo-crm/revalidate')
    expect(refreshEndpoint('suaembe.com')).toBe('/api/seo-crm/revalidate')
  })
})

describe('pushRevalidate', () => {
  it('thiếu khóa gốc thì không gọi', async () => {
    const old = process.env.SEO_SITE_KEY; delete process.env.SEO_SITE_KEY
    const f = ok()
    expect(await pushRevalidate('xemtarot.com.vn', '/blog', f)).toBe(false)
    expect(f).not.toHaveBeenCalled()
    if (old) process.env.SEO_SITE_KEY = old
  })
  it('gửi khóa riêng của web, không gửi khóa gốc', async () => {
    const old = process.env.SEO_SITE_KEY; process.env.SEO_SITE_KEY = 'khoa-goc-du-dai-16-ky-tu'
    const f = ok()
    expect(await pushRevalidate('xemtarot.com.vn', '/blog', f)).toBe(true)
    const init = (f as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1] as RequestInit
    const key = (init.headers as Record<string, string>)['x-seo-key']
    expect(key).toHaveLength(64)
    expect(key).not.toBe('khoa-goc-du-dai-16-ky-tu')
    process.env.SEO_SITE_KEY = old
  })
  it('sau khi báo làm mới thì ghé trang một lần để web dựng lại ngay', async () => {
    process.env.SEO_SITE_KEY = 'khoa-goc-du-dai-16-ky-tu'
    const f = ok()
    expect(await pushRevalidate('xemtarot.com.vn', '/boi-bai-tarot/cong-viec', f)).toBe(true)
    const calls = (f as unknown as ReturnType<typeof vi.fn>).mock.calls
    expect(calls).toHaveLength(2)
    expect(calls[0][0]).toBe('https://xemtarot.com.vn/api/seo-crm/revalidate')
    expect(calls[1][0]).toBe('https://xemtarot.com.vn/boi-bai-tarot/cong-viec')
    expect((calls[1][1] as RequestInit).method).toBe('GET')
  })
  it('web từ chối lệnh làm mới thì không ghé trang và trả false', async () => {
    process.env.SEO_SITE_KEY = 'khoa-goc-du-dai-16-ky-tu'
    const f = ok({}, 401)
    expect(await pushRevalidate('xemtarot.com.vn', '/', f)).toBe(false)
    expect(f).toHaveBeenCalledTimes(1)
  })
  it('lỗi mạng thì trả false chứ không ném lỗi', async () => {
    process.env.SEO_SITE_KEY = 'khoa-goc-du-dai-16-ky-tu'
    expect(await pushRevalidate('xemtarot.com.vn', '/', vi.fn(async () => { throw new Error('x') }) as unknown as typeof fetch)).toBe(false)
  })
})
