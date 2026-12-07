'use server'
import { revalidatePath } from 'next/cache'
import { runUptime } from '@/lib/jobs/uptime'
import { notifyCritical } from '@/lib/notify/email'
import { createAdminClient } from '@/lib/supabase/admin'
import { requireAdmin } from '@/lib/users/session'

/** Nút "Kiểm tra ngay": đo thật từ máy chủ, giống route cron uptime. Chỉ Admin. */
export async function checkUptimeNow(): Promise<{ ok?: string; error?: string }> {
  const g = await requireAdmin()
  if (!g.ok) return { error: g.error }
  try {
    const sb = createAdminClient()
    const out = await runUptime(sb)
    await notifyCritical(sb, out.alerts.newCritical)
    revalidatePath('/', 'layout')
    return { ok: `Đã kiểm tra: ${out.up} web sống, ${out.down} không truy cập được` }
  } catch (e) {
    console.error('[checkUptimeNow]', e)
    return { error: 'Kiểm tra thất bại, xem log máy chủ' }
  }
}
