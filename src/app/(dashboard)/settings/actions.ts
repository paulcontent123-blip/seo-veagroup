'use server'
import { revalidatePath } from 'next/cache'
import { emailConfigured, EMAIL_SETTING_KEY, loadEmailSetting, parseRecipients, sendEmail } from '@/lib/notify/email'
import { thresholdSchema, toRuleParams } from '@/lib/settings/thresholds'
import { createClient } from '@/lib/supabase/server'
import { writeAuditLog } from '@/lib/users/admin-api'
import { requireAdmin } from '@/lib/users/session'

export type SettingsState = { error?: string; ok?: string } | null

/** Lưu ngưỡng vào alert_rules (RLS: chỉ Admin). Áp dụng từ lần đồng bộ kế tiếp. */
export async function saveThresholds(_prev: SettingsState, fd: FormData): Promise<SettingsState> {
  const g = await requireAdmin()
  if (!g.ok) return { error: g.error }
  const p = thresholdSchema.safeParse(Object.fromEntries(fd))
  if (!p.success) return { error: p.error.issues[0].message }

  const sb = await createClient()
  const { data: current, error } = await sb.from('alert_rules').select('type, params')
  if (error) return { error: error.message }
  const old = new Map((current ?? []).map(r => [r.type as string, r.params as Record<string, unknown>]))
  const rows = Object.entries(toRuleParams(p.data)).map(([type, params]) => ({ type, params: { ...old.get(type), ...params } }))
  const up = await sb.from('alert_rules').upsert(rows, { onConflict: 'type' }).select('type')
  if (up.error) return { error: up.error.message }

  await writeAuditLog(g.me.userId, 'settings.thresholds', 'alert_rules', 'all', p.data)
  revalidatePath('/settings')
  return { ok: 'Đã lưu ngưỡng. Áp dụng từ lần Sync kế tiếp.' }
}

export async function saveAlertEmail(_prev: SettingsState, fd: FormData): Promise<SettingsState> {
  const g = await requireAdmin()
  if (!g.ok) return { error: g.error }
  const r = parseRecipients(String(fd.get('recipients') ?? ''))
  if ('error' in r) return r
  const enabled = fd.get('enabled') === 'on'
  if (enabled && !r.value.length) return { error: 'Bật gửi email thì cần ít nhất một địa chỉ nhận' }

  const sb = await createClient()
  const { error } = await sb.from('app_settings').upsert({ key: EMAIL_SETTING_KEY, value: { enabled, recipients: r.value } }, { onConflict: 'key' })
  if (error) return { error: error.message }
  await writeAuditLog(g.me.userId, 'settings.alert_email', 'app_settings', EMAIL_SETTING_KEY, { enabled, recipients: r.value })
  revalidatePath('/settings')
  return { ok: enabled && !emailConfigured() ? 'Đã lưu. Máy chủ chưa có khóa Resend nên chưa gửi được thư.' : 'Đã lưu email nhận cảnh báo' }
}

/** Gửi thư thử tới danh sách ĐÃ LƯU (không nhận địa chỉ tùy ý từ trình duyệt). */
export async function sendTestEmail(): Promise<SettingsState> {
  const g = await requireAdmin()
  if (!g.ok) return { error: g.error }
  const setting = await loadEmailSetting(await createClient())
  if (!setting.recipients.length) return { error: 'Chưa lưu địa chỉ nhận nào' }
  const r = await sendEmail(setting.recipients, 'VEA SEO: thư thử', 'Đây là thư thử từ VEA SEO Dashboard. Nếu bạn nhận được, email cảnh báo đã cấu hình đúng.')
  return 'error' in r ? r : { ok: `Đã gửi thư thử tới ${setting.recipients.join(', ')}` }
}
