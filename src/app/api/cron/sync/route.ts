import { createAdminClient } from '@/lib/supabase/admin'
import { cronGuard, json } from '@/lib/jobs/guard'
import { indexBudget, indexDeps, runIndexStatus } from '@/lib/jobs/index-status'
import { runSync } from '@/lib/jobs/sync'
import { notifyCritical } from '@/lib/notify/email'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 300

export async function GET(request: Request) {
  const denied = cronGuard(request)
  if (denied) return denied
  const started = Date.now()
  try {
    const sb = createAdminClient()
    const out = await runSync(sb, { APP_ENV: process.env.APP_ENV, DATA_SOURCE: process.env.DATA_SOURCE })
    if (out.kind === 'rejected') return json({ error: out.reason }, out.status)
    await notifyCritical(sb, out.alerts.newCritical)
    // Hỏi index sau khi số liệu đã ghi xong. Hàm này không ném lỗi nên không làm đồng bộ thành hỏng.
    const index = await runIndexStatus(indexDeps(sb), indexBudget(Date.now() - started))
    console.log('[cron/sync] hỏi index', JSON.stringify(index))
    return json({
      runId: out.runId, status: out.status, domains: out.domains, rowsUpserted: out.rowsUpserted,
      durationMs: out.durationMs, slowest: out.slowest,
      alerts: out.alerts, errors: out.errors, pageQueryErrors: out.pageQueryErrors, index,
    }, out.status === 'failed' ? 500 : 200)
  } catch (e) {
    console.error('[cron/sync]', e)
    return json({ error: 'Đồng bộ thất bại. Xem log máy chủ.' }, 500)
  }
}
