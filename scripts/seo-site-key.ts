// In khóa riêng của một web để dán vào cấu hình web đó (SEO_SITE_KEY). Dùng: npm run seo:site-key suaembe.com
// Khóa gốc (SEO_SITE_KEY) đọc từ .env.local và PHẢI giống giá trị đang đặt trên Vercel, nếu không web sẽ bị từ chối.
import { siteKeyFor } from '../src/lib/seo/site-key'
import { isFixableSite } from '../src/lib/seo/fixes'

const site = process.argv[2]
const master = process.env.SEO_SITE_KEY
if (!site || !isFixableSite(site) || site === 'demo') {
  console.error('Dùng: npm run seo:site-key <tên miền>   (tên miền phải nằm trong FIXABLE_SITES)')
  process.exit(1)
}
if (!master || master.length < 16) { console.error('Thiếu SEO_SITE_KEY (>= 16 ký tự) trong .env.local'); process.exit(1) }
console.log(siteKeyFor(master, site))
