// API chỉ đọc cho website: web hỏi dashboard xem trang có sửa đổi nào không.
// Mỗi web gửi tên miền (x-seo-site) và khóa riêng (x-seo-key); khóa chỉ mở được sửa đổi của chính web đó.
import { createAdminClient } from '@/lib/supabase/admin'
import { json } from '@/lib/jobs/guard'
import { pathAllowed } from '@/lib/seo/fixes'
import { checkSiteKey } from '@/lib/seo/site-key'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(request: Request) {
  const master = process.env.SEO_SITE_KEY
  if (!master || master.length < 16) return json({ error: 'SEO_SITE_KEY chưa được cấu hình' }, 503)
  const site = request.headers.get('x-seo-site') || 'demo'
  if (!checkSiteKey(master, site, request.headers.get('x-seo-key') ?? '')) return json({ error: 'Unauthorized' }, 401)

  const path = new URL(request.url).searchParams.get('path') ?? ''
  if (!pathAllowed(site, path)) return json({ error: 'path không hợp lệ' }, 400)

  const { data, error } = await createAdminClient().from('seo_overrides')
    .select('field, value').eq('site', site).eq('path', path).eq('status', 'applied')
  if (error) return json({ error: 'Không đọc được dữ liệu' }, 500)
  return json(Object.fromEntries((data ?? []).map(r => [r.field as string, r.value as string])))
}
