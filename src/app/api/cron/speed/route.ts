import { createAdminClient } from '@/lib/supabase/admin'
import { cronGuard, json } from '@/lib/jobs/guard'
import { runSpeedJob, speedDeps } from '@/lib/jobs/speed'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 300

/** Lịch đo tốc độ (thay đổi 035): pg_cron gọi ba lượt mỗi đêm, route tự chọn trang đến hạn. */
export async function GET(request: Request) {
  const denied = cronGuard(request)
  if (denied) return denied
  try {
    return json(await runSpeedJob(speedDeps(createAdminClient())))
  } catch (e) {
    console.error('[cron/speed]', e)
    return json({ error: 'Đo tốc độ theo lịch thất bại. Xem log máy chủ.' }, 500)
  }
}
