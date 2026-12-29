import { createAdminClient } from '@/lib/supabase/admin'
import { cronGuard, json } from '@/lib/jobs/guard'
import { runScheduledScan } from '@/lib/jobs/seo-scan'
import { notifyAutoFixReverted } from '@/lib/notify/email'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 300

/** Lịch quét SEO (thay đổi 029): pg_cron gọi mỗi đêm, route tự chọn web đến hạn theo chu kỳ trong Settings. */
export async function GET(request: Request) {
  const denied = cronGuard(request)
  if (denied) return denied
  try {
    const sb = createAdminClient()
    const out = await runScheduledScan(sb)
    await notifyAutoFixReverted(sb, out.batch?.reverted ?? [])
    return json(out)
  } catch (e) {
    console.error('[cron/seo-scan]', e)
    return json({ error: 'Quét SEO theo lịch thất bại. Xem log máy chủ.' }, 500)
  }
}
