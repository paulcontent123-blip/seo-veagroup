'use server'
import { revalidatePath } from 'next/cache'
import { runSync } from '@/lib/jobs/sync'
import { runUptime } from '@/lib/jobs/uptime'
import { notifyCritical } from '@/lib/notify/email'
import { createAdminClient } from '@/lib/supabase/admin'
import { writeAuditLog } from '@/lib/users/admin-api'
import { requireAdmin } from '@/lib/users/session'

export type SyncState = { error?: string; ok?: string } | null

/** Nút Sync trên thanh tiêu đề: đồng bộ dữ liệu rồi kiểm tra uptime (giống hai route cron). Chỉ Admin. */
export async function syncNow(): Promise<SyncState> {
  const g = await requireAdmin()
  if (!g.ok) return { error: g.error }
  try {
    const sb = createAdminClient()
    const out = await runSync(sb, { APP_ENV: process.env.APP_ENV, DATA_SOURCE: process.env.DATA_SOURCE })
    if (out.kind === 'rejected') return { error: out.reason }
    const up = await runUptime(sb)
    await notifyCritical(sb, [...out.alerts.newCritical, ...up.alerts.newCritical])
    await writeAuditLog(g.me.userId, 'data.sync', 'sync_run', out.runId, { status: out.status, rows: out.rowsUpserted, up: up.up, down: up.down })
    revalidatePath('/', 'layout')
    if (out.status === 'failed') return { error: 'Đồng bộ thất bại, xem log máy chủ' }
    return { ok: `Xong: ${up.up} web sống, ${up.down} không truy cập được` }
  } catch (e) {
    console.error('[syncNow]', e)
    return { error: 'Đồng bộ thất bại, xem log máy chủ' }
  }
}
