import { createAdminClient } from '@/lib/supabase/admin'
import { cronGuard, json } from '@/lib/jobs/guard'
import { runSync } from '@/lib/jobs/sync'
import { notifyCritical } from '@/lib/notify/email'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 300

export async function GET(request: Request) {
  const denied = cronGuard(request)
  if (denied) return denied
  try {
    const sb = createAdminClient()
    const out = await runSync(sb, { APP_ENV: process.env.APP_ENV, DATA_SOURCE: process.env.DATA_SOURCE })
    if (out.kind === 'rejected') return json({ error: out.reason }, out.status)
    await notifyCritical(sb, out.alerts.newCritical)
    return json({
      runId: out.runId, status: out.status, domains: out.domains, rowsUpserted: out.rowsUpserted,
      durationMs: out.durationMs, slowest: out.slowest,
      alerts: out.alerts, errors: out.errors,
    }, out.status === 'failed' ? 500 : 200)
  } catch (e) {
    console.error('[cron/sync]', e)
    return json({ error: 'Đồng bộ thất bại. Xem log máy chủ.' }, 500)
  }
}
