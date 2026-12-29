// Gửi email cảnh báo qua Resend. Cần RESEND_API_KEY và ALERT_EMAIL_FROM (địa chỉ thuộc tên miền đã xác thực).
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'

export const EMAIL_SETTING_KEY = 'alert_email'
export interface EmailSetting { enabled: boolean; recipients: string[] }
export const emailConfigured = () => Boolean(process.env.RESEND_API_KEY && process.env.ALERT_EMAIL_FROM)

export function parseRecipients(text: string): { value: string[] } | { error: string } {
  const list = [...new Set(text.split(/[\s,;]+/).map(s => s.trim().toLowerCase()).filter(Boolean))]
  if (list.length > 10) return { error: 'Tối đa 10 địa chỉ nhận' }
  const bad = list.find(e => !z.email().safeParse(e).success)
  return bad ? { error: `Email không hợp lệ: ${bad}` } : { value: list }
}

export async function loadEmailSetting(sb: SupabaseClient): Promise<EmailSetting> {
  const { data } = await sb.from('app_settings').select('value').eq('key', EMAIL_SETTING_KEY).maybeSingle()
  const v = data?.value as Partial<EmailSetting> | undefined
  return { enabled: v?.enabled === true, recipients: Array.isArray(v?.recipients) ? v.recipients : [] }
}

export async function sendEmail(to: string[], subject: string, text: string, fetchImpl: typeof fetch = fetch): Promise<{ ok: true } | { error: string }> {
  if (!emailConfigured()) return { error: 'Máy chủ chưa cấu hình RESEND_API_KEY và ALERT_EMAIL_FROM' }
  try {
    const res = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST', signal: AbortSignal.timeout(10_000),
      headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: process.env.ALERT_EMAIL_FROM, to, subject, text }),
    })
    if (res.ok) return { ok: true }
    const body = (await res.json().catch(() => ({}))) as { message?: string }
    return { error: `Resend từ chối (${res.status}): ${body.message ?? 'không rõ lý do'}`.slice(0, 200) }
  } catch {
    return { error: 'Không kết nối được dịch vụ gửi email' }
  }
}

export interface NewAlert { hostname: string; message: string }

export function digest(alerts: NewAlert[], mock: boolean): { subject: string; text: string } {
  const tag = mock ? '[DỮ LIỆU MÔ PHỎNG] ' : ''
  return {
    subject: `${tag}VEA SEO: ${alerts.length} cảnh báo nghiêm trọng mới`,
    text: [
      mock ? 'Lưu ý: số liệu GSC/GA4 hiện là mô phỏng, không phải số thật.\n' : '',
      ...alerts.map(a => `• ${a.hostname}: ${a.message}`),
      '',
      `Xem chi tiết: ${process.env.APP_BASE_URL ?? ''}/alerts`,
    ].filter((l, i) => l !== '' || i > 0).join('\n'),
  }
}

/** Báo khi chặn an toàn của Tự sửa kích hoạt trong lịch chạy đêm (thay đổi 029). Chưa cấu hình email thì bỏ qua; trang Audit vẫn hiện. */
export async function notifyAutoFixReverted(sb: SupabaseClient, items: { site: string; reason: string }[]): Promise<void> {
  if (!items.length || !emailConfigured()) return
  try {
    const setting = await loadEmailSetting(sb)
    if (!setting.enabled || !setting.recipients.length) return
    const r = await sendEmail(setting.recipients, `VEA SEO: Tự sửa đã hoàn tác và tự tắt ở ${items.length} web`, [
      ...items.map(i => `• ${i.site}: ${i.reason}`), '', 'Kiểm tra các trang đó trên web trước khi bật lại Tự sửa.', `${process.env.APP_BASE_URL ?? ''}/audit`,
    ].join('\n'))
    if ('error' in r) console.error('[email]', r.error)
  } catch (e) {
    console.error('[email]', e)
  }
}

/** Gửi tóm tắt cảnh báo Critical vừa mở. Lỗi gửi thư không làm hỏng việc đồng bộ. */
export async function notifyCritical(sb: SupabaseClient, alerts: NewAlert[]): Promise<void> {
  if (!alerts.length || !emailConfigured()) return
  try {
    const setting = await loadEmailSetting(sb)
    if (!setting.enabled || !setting.recipients.length) return
    const { subject, text } = digest(alerts, (process.env.DATA_SOURCE ?? 'mock') === 'mock')
    const r = await sendEmail(setting.recipients, subject, text)
    if ('error' in r) console.error('[email]', r.error)
  } catch (e) {
    console.error('[email]', e)
  }
}
