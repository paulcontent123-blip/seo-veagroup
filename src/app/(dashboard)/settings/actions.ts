'use server'
import { revalidatePath } from 'next/cache'
import { emailConfigured, EMAIL_SETTING_KEY, loadEmailSetting, parseRecipients, sendEmail } from '@/lib/notify/email'
import { parseSchedule, SCHEDULE_KEY } from '@/lib/jobs/seo-schedule'
import { ALERT_TYPE_INFO, isAlertType } from '@/lib/settings/alert-types'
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

/**
 * Bật / tắt một loại cảnh báo cho mọi web (thay đổi 030). Tắt thì đóng luôn cảnh báo đang mở của loại đó.
 * Ghi `enabled` TRƯỚC rồi mới đóng: làm ngược lại thì job uptime chạy xen giữa sẽ mở lại cảnh báo vừa đóng.
 */
export async function setAlertEnabled(type: string, enabled: boolean): Promise<SettingsState> {
  const g = await requireAdmin()
  if (!g.ok) return { error: g.error }
  if (!isAlertType(type) || typeof enabled !== 'boolean') return { error: 'Loại cảnh báo không hợp lệ' }
  const { label } = ALERT_TYPE_INFO[type]

  const sb = await createClient()
  // Không gửi `params`: ngưỡng đã đặt giữ nguyên.
  const saved = await sb.from('alert_rules').upsert({ type, enabled }, { onConflict: 'type' }).select('type')
  if (saved.error) return { error: saved.error.message }

  let closed = 0
  let closeError: string | null = null
  if (!enabled) {
    const r = await sb.from('alerts')
      .update({ status: 'resolved', resolved_by: g.me.userId, resolved_at: new Date().toISOString() })
      .eq('type', type).in('status', ['open', 'acked']).select('id')
    if (r.error) closeError = r.error.message
    else closed = r.data?.length ?? 0
  }

  await writeAuditLog(g.me.userId, 'settings.alert_type', 'alert_rules', type, { enabled, closed, ...(closeError ? { closeError } : {}) })
  revalidatePath('/', 'layout')   // số cảnh báo ở menu, Overview, Alerts, Audit
  if (enabled) return { ok: `Đã bật cảnh báo ${label}. Web còn vượt ngưỡng sẽ hiện lại ở lần kiểm kế tiếp.` }
  if (closeError) return { ok: `Đã tắt cảnh báo ${label}. Chưa đóng được cảnh báo đang mở, hệ thống sẽ tự đóng ở lần kiểm kế tiếp.` }
  return { ok: `Đã tắt cảnh báo ${label}${closed ? `, đóng ${closed} cảnh báo` : ''}.` }
}

/** Lịch quét SEO (thay đổi 029): chu kỳ 3 hoặc 7 ngày, tạm dừng, và có cho lịch tự sửa hay không. Có hiệu lực từ đêm kế tiếp. */
export async function saveScanSchedule(_prev: SettingsState, fd: FormData): Promise<SettingsState> {
  const g = await requireAdmin()
  if (!g.ok) return { error: g.error }
  const cycle = String(fd.get('cycle') ?? '')
  if (!['3', '7', 'pause'].includes(cycle)) return { error: 'Chu kỳ không hợp lệ' }
  const sb = await createClient()
  const { data } = await sb.from('app_settings').select('value').eq('key', SCHEDULE_KEY).maybeSingle()
  const old = parseSchedule(data?.value)
  // Tạm dừng thì nhớ chu kỳ cũ để bật lại không phải chọn từ đầu.
  const value = { everyDays: cycle === 'pause' ? old.everyDays : cycle === '7' ? 7 : 3, paused: cycle === 'pause', autoFix: fd.get('autoFix') === 'on' }
  const { error } = await sb.from('app_settings').upsert({ key: SCHEDULE_KEY, value }, { onConflict: 'key' })
  if (error) return { error: error.message }
  await writeAuditLog(g.me.userId, 'settings.seo_scan_schedule', 'app_settings', SCHEDULE_KEY, value)
  revalidatePath('/settings'); revalidatePath('/audit')
  return { ok: value.paused ? 'Đã tạm dừng lịch quét SEO' : `Đã lưu: quét mỗi web ${value.everyDays} ngày một lần` }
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
