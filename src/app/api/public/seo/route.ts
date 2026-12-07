// API chỉ đọc cho website (Hướng B): web hỏi CRM xem trang có tiêu đề/mô tả ghi đè không. v1: chỉ site mẫu.
import { createHash, timingSafeEqual } from 'node:crypto'
import { createAdminClient } from '@/lib/supabase/admin'
import { json } from '@/lib/jobs/guard'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const digest = (s: string) => createHash('sha256').update(s).digest()

export async function GET(request: Request) {
  const secret = process.env.SEO_SITE_KEY
  if (!secret || secret.length < 16) return json({ error: 'SEO_SITE_KEY chưa được cấu hình' }, 503)
  if (!timingSafeEqual(digest(request.headers.get('x-seo-key') ?? ''), digest(secret))) return json({ error: 'Unauthorized' }, 401)

  const path = new URL(request.url).searchParams.get('path') ?? ''
  if (!/^\/demo-site(\/[a-z0-9-]+)?$/.test(path)) return json({ error: 'path không hợp lệ' }, 400)

  const { data, error } = await createAdminClient().from('seo_overrides')
    .select('field, value').eq('site', 'demo').eq('path', path).eq('status', 'applied')
  if (error) return json({ error: 'Không đọc được dữ liệu' }, 500)
  return json(Object.fromEntries((data ?? []).map(r => [r.field as string, r.value as string])))
}
