'use server'
import { revalidatePath } from 'next/cache'
import { kwpUsage } from '@/lib/kwp/client'
import { removeKwpKey, saveKwpKey, setDailyLimit } from '@/lib/kwp/store'
import { KwpError, type KwpUsage } from '@/lib/kwp/types'
import { createAdminClient } from '@/lib/supabase/admin'
import { writeAuditLog } from '@/lib/users/admin-api'
import { requireAdmin } from '@/lib/users/session'
import type { SettingsState } from '../actions'

export type KwpCheck = { ok?: string; error?: string; usage?: KwpUsage }

const MAX_DAILY = 1000
const KEY_RE = /^[\x21-\x7e]{8,200}$/ // ký tự in được, không khoảng trắng

/** /usage trả 200 cả với gói không có API; chỉ nhận key khi gói cho dùng API (apiIncluded không phải false). */
const noApi = (u: KwpUsage): string | null => (u.apiIncluded === false
  ? `Key hợp lệ nhưng gói${u.plan ? ' ' + u.plan : ''} không có API (cần Starter hoặc Pro). Key chưa được lưu.` : null)

const describe = (u: KwpUsage) => [
  u.plan ? `gói ${u.plan}` : null,
  u.remaining !== null ? `còn ${u.remaining.toLocaleString('vi-VN')} credit` : null,
].filter(Boolean).join(', ')

/** Kiểm tra key bằng GET /usage (0 credit). Không lưu gì. */
export async function testKwpKey(key: string): Promise<KwpCheck> {
  const g = await requireAdmin()
  if (!g.ok) return { error: g.error }
  const k = String(key ?? '').trim()
  if (!KEY_RE.test(k)) return { error: 'API key trông không hợp lệ (không có khoảng trắng, dài 8–200 ký tự).' }
  try {
    const usage = await kwpUsage(k)
    const blocked = noApi(usage)
    if (blocked) return { error: blocked, usage }
    return { ok: `Key dùng được${describe(usage) ? ': ' + describe(usage) : ''}.`, usage }
  } catch (e) {
    return { error: e instanceof KwpError ? e.message : 'Không kiểm tra được key.' }
  }
}

/** Chỉ lưu khi GET /usage thành công. Key không bao giờ được trả về trình duyệt hay ghi log. */
export async function saveKwpApiKey(key: string): Promise<KwpCheck> {
  const g = await requireAdmin()
  if (!g.ok) return { error: g.error }
  const k = String(key ?? '').trim()
  if (!KEY_RE.test(k)) return { error: 'API key trông không hợp lệ (không có khoảng trắng, dài 8–200 ký tự).' }
  let usage: KwpUsage
  try { usage = await kwpUsage(k) } catch (e) { return { error: e instanceof KwpError ? e.message : 'Không kiểm tra được key.' } }
  const blocked = noApi(usage)
  if (blocked) return { error: blocked, usage }
  try { await saveKwpKey(createAdminClient(), k) } catch (e) { return { error: e instanceof Error ? e.message : 'Không lưu được key.' } }
  await writeAuditLog(g.me.userId, 'kwp.key_saved', 'integrations', 'kwp', {}).catch(() => undefined)
  revalidatePath('/settings')
  revalidatePath('/keywords')
  return { ok: `Đã lưu key${describe(usage) ? ' (' + describe(usage) + ')' : ''}.`, usage }
}

export async function deleteKwpApiKey(): Promise<SettingsState> {
  const g = await requireAdmin()
  if (!g.ok) return { error: g.error }
  try { await removeKwpKey(createAdminClient()) } catch (e) { return { error: e instanceof Error ? e.message : 'Không xóa được key.' } }
  await writeAuditLog(g.me.userId, 'kwp.key_deleted', 'integrations', 'kwp', {}).catch(() => undefined)
  revalidatePath('/settings')
  revalidatePath('/keywords')
  return { ok: 'Đã xóa API key keywordplanner.vn' }
}

export async function saveKwpDailyLimit(credits: number): Promise<SettingsState> {
  const g = await requireAdmin()
  if (!g.ok) return { error: g.error }
  const n = Number(credits)
  if (!Number.isInteger(n) || n < 0 || n > MAX_DAILY) return { error: `Giới hạn ngày phải là số nguyên từ 0 đến ${MAX_DAILY} (0 = tạm khóa chạy mới).` }
  try { await setDailyLimit(createAdminClient(), n) } catch (e) { return { error: e instanceof Error ? e.message : 'Không lưu được giới hạn.' } }
  await writeAuditLog(g.me.userId, 'kwp.daily_limit', 'app_settings', 'kwp_daily_credit_limit', { credits: n }).catch(() => undefined)
  revalidatePath('/settings')
  revalidatePath('/keywords')
  return { ok: `Đã đặt giới hạn ${n} credit/ngày` }
}
