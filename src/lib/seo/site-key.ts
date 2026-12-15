// Khóa riêng cho từng web được sửa. Web chỉ giữ khóa của chính nó, không biết khóa gốc SEO_SITE_KEY.
// Khóa web thật = HMAC-SHA256(khóa gốc, tên miền) nên không cần lưu khóa ở đâu cả, đổi khóa gốc là mọi khóa cũ vô hiệu.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'

const digest = (s: string) => createHash('sha256').update(s).digest()
const same = (a: string, b: string) => timingSafeEqual(digest(a), digest(b))

export const siteKeyFor = (master: string, site: string) => createHmac('sha256', master).update(`seo-site:${site}`).digest('hex')

/**
 * Khóa gửi lên có đúng cho web này không. Web mẫu chạy chung máy với dashboard nên dùng thẳng khóa gốc (giữ như phần 1);
 * web thật phải dùng khóa riêng của nó.
 */
export function checkSiteKey(master: string | undefined, site: string, provided: string): boolean {
  if (!master || master.length < 16 || !provided) return false
  return same(provided, site === 'demo' ? master : siteKeyFor(master, site))
}
