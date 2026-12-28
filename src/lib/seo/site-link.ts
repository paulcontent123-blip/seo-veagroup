// Liên lạc từ dashboard sang web đã cài gói nhận sửa đổi (thay đổi 014):
//  - pushRevalidate: báo web làm mới ngay trang vừa sửa/hoàn tác (web dựng sẵn trang nên không tự biết).
//  - checkInstalled: web đã cài gói chưa (web trả header x-seo-crm: 1).
// Chỉ gọi tới web nằm trong FIXABLE_SITES (không nhận địa chỉ tùy ý), chỉ https, có giới hạn thời gian.
import { isFixableSite } from './fixes'
import { siteKeyFor } from './site-key'

const origin = (site: string) => (isFixableSite(site) && site !== 'demo' ? `https://${site}` : null)

/** Web chạy WordPress (cài gói bằng mu-plugin, thay đổi 019): đường nhận lệnh làm mới khác web Next.js. */
const WORDPRESS_SITES: readonly string[] = ['bookingkoc.com.vn']
export const refreshEndpoint = (site: string) => (WORDPRESS_SITES.includes(site) ? '/wp-json/vea-seo/v1/purge' : '/api/seo-crm/revalidate')

/**
 * Báo web làm mới trang `path`, rồi ghé trang đó một lần: web phát bản cũ cho lượt xem đầu và dựng lại ở nền, nên nếu không ghé thì lần
 * quét lại ngay sau đó vẫn thấy bản cũ. Trả true nếu web nhận lệnh làm mới. Lỗi gì cũng trả false, không làm hỏng thao tác sửa
 * (web sẽ tự làm mới sau tối đa 1 giờ).
 */
export async function pushRevalidate(site: string, path: string, fetcher: typeof fetch = fetch): Promise<boolean> {
  const base = origin(site)
  const master = process.env.SEO_SITE_KEY
  if (!base || !master || master.length < 16) return false
  try {
    const res = await fetcher(`${base}${refreshEndpoint(site)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-seo-key': siteKeyFor(master, site) },
      body: JSON.stringify({ path }),
      signal: AbortSignal.timeout(5000),
      cache: 'no-store',
    })
    if (!res.ok) return false
    await fetcher(`${base}${path}`, { method: 'GET', signal: AbortSignal.timeout(8000), cache: 'no-store' }).then(r => r.body?.cancel(), () => {})
    return true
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

/**
 * Báo web làm mới nhiều trang, từng trang một và nghỉ giữa các trang. Mỗi trang được ghé một lần nên web dựng lại trang đó ngay;
 * dựng lại nhiều trang cùng lúc làm máy chủ nhỏ và Supabase quá tải: có trang đọc dữ liệu lỗi, dựng ra bản 404 hoặc không có thẻ
 * (đã xảy ra với xemtarot ngày 18/12). Dừng khi hết `budgetMs`; trang chưa làm xong tính vào số trả về ("chưa làm mới").
 */
export async function pushMany(site: string, paths: string[], budgetMs = 45_000, fetcher: typeof fetch = fetch): Promise<number> {
  const deadline = Date.now() + budgetMs
  let notDone = 0
  for (let i = 0; i < paths.length; i++) {
    if (Date.now() > deadline) { notDone += paths.length - i; break }
    if (!(await pushRevalidate(site, paths[i], fetcher))) notDone++
    await new Promise(r => setTimeout(r, 700))
  }
  return notDone
}
