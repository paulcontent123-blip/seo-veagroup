import { createAdminClient } from '@/lib/supabase/admin'
import { cronGuard, json } from '@/lib/jobs/guard'
import { runUptime } from '@/lib/jobs/uptime'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 300

export async function GET(request: Request) {
  const denied = cronGuard(request)
  if (denied) return denied
  try {
    return json(await runUptime(createAdminClient()))
  } catch (e) {
    console.error('[cron/uptime]', e)
    return json({ error: 'Kiểm tra uptime thất bại. Xem log máy chủ.' }, 500)
  }
}
