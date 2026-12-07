// Quét sẵn mọi domain đang hoạt động (và site mẫu nếu ứng dụng đang chạy) để nạp dữ liệu trước khi trình bày.
// Chạy: npm run audit:all            (cần .env.local; chỉ đọc web, ghi vào bảng seo_*)
//       npm run audit:all -- nothue.com suaembe.com   (chỉ vài domain)
import { createClient } from '@supabase/supabase-js'
import { mapLimit } from '../src/lib/jobs/pool'
import { runScan } from '../src/lib/seo/store'

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('Thiếu NEXT_PUBLIC_SUPABASE_URL hoặc SUPABASE_SERVICE_ROLE_KEY (đặt trong .env.local)')
  const sb = createClient(url, key, { auth: { persistSession: false } })

  let sites = process.argv.slice(2)
  if (!sites.length) {
    const { data, error } = await sb.from('domains').select('hostname').eq('status', 'active').order('hostname')
    if (error) throw new Error(error.message)
    sites = (data ?? []).map(d => d.hostname as string)
  }
  await mapLimit(sites, 3, async site => {
    const out = await runScan(sb, site, null)
    console.log('error' in out ? `✗ ${site}: ${out.error}` : `✓ ${site}: ${out.pages} trang`)
  })
}

main().catch(e => { console.error(e.message ?? e); process.exit(1) })
