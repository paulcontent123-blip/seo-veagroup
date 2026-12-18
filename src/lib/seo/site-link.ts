// Liên lạc từ dashboard sang web đã cài gói nhận sửa đổi (thay đổi 014):
//  - pushRevalidate: báo web làm mới ngay trang vừa sửa/hoàn tác (web dựng sẵn trang nên không tự biết).
//  - checkInstalled: web đã cài gói chưa (web trả header x-seo-crm: 1).
// Chỉ gọi tới web nằm trong FIXABLE_SITES (không nhận địa chỉ tùy ý), chỉ https, có giới hạn thời gian.
import { isFixableSite } from './fixes'
import { siteKeyFor } from './site-key'

const origin = (site: string) => (isFixableSite(site) && site !== 'demo' ? `https://${site}` : null)

/** Báo web làm mới trang `path`. Lỗi gì cũng trả false, không làm hỏng thao tác sửa (web sẽ tự làm mới sau vài phút). */
export async function pushRevalidate(site: string, path: string, fetcher: typeof fetch = fetch): Promise<boolean> {
  const base = origin(site)
  const master = process.env.SEO_SITE_KEY
  if (!base || !master || master.length < 16) return false
  try {
    const res = await fetcher(`${base}/api/seo-crm/revalidate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-seo-key': siteKeyFor(master, site) },
      body: JSON.stringify({ path }),
      signal: AbortSignal.timeout(5000),
      cache: 'no-store',
    })
    return res.ok
  } catch { return false }
}

/** Web đã cài gói chưa: tải trang chủ và đọc header x-seo-crm. null = không kết nối được. */
export async function checkInstalled(site: string, fetcher: typeof fetch = fetch): Promise<boolean | null> {
  const base = origin(site)
  if (!base) return null
  try {
    const res = await fetcher(`${base}/`, { method: 'HEAD', signal: AbortSignal.timeout(8000), cache: 'no-store', redirect: 'follow' })
    return res.headers.get('x-seo-crm') === '1'
  } catch { return null }
}
