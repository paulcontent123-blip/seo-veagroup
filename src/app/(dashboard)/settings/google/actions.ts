'use server'
import { revalidatePath } from 'next/cache'
import { addDays, iso, lastDataDate } from '@/lib/dates'
import { ga4Daily, listGa4Properties, listGscSites } from '@/lib/google/api'
import { getAccessToken, parseServiceAccount } from '@/lib/google/auth'
import { loadServiceAccount, MODE_KEY } from '@/lib/google/store'
import { runSync } from '@/lib/jobs/sync'
import { matchGscSite } from '@/lib/providers/live'
import { createAdminClient } from '@/lib/supabase/admin'
import { writeAuditLog } from '@/lib/users/admin-api'
import { requireAdmin } from '@/lib/users/session'
import type { SettingsState } from '../actions'
import { importGa4Mapping } from '../ga4/actions'

export interface CheckResult {
  error?: string
  email?: string
  gsc?: { matched: string[]; missing: string[]; error?: string }
  ga4?: { properties: number; error?: string }
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 250)

/** Lưu khóa (sau khi đăng nhập thử thành công). Khóa không bao giờ được trả về trình duyệt, không ghi log. */
export async function saveGoogleKey(text: string): Promise<SettingsState> {
  const g = await requireAdmin()
  if (!g.ok) return { error: g.error }
  const p = parseServiceAccount(String(text))
  if ('error' in p) return p
  try { await getAccessToken(p.value) } catch (e) { return { error: message(e) } }

  const sb = createAdminClient()
  const { error } = await sb.rpc('set_google_secret', { p_secret: JSON.stringify({ type: 'service_account', ...p.value }) })
  if (error) return { error: `Không lưu được khóa (đã áp migration chưa?): ${error.message}` }
  await writeAuditLog(g.me.userId, 'google.key_saved', 'integrations', 'google', { email: p.value.client_email })
  revalidatePath('/settings')
  return { ok: `Đã lưu khóa của ${p.value.client_email}. Bấm "Kiểm tra kết nối".` }
}

export async function deleteGoogleKey(): Promise<SettingsState> {
  const g = await requireAdmin()
  if (!g.ok) return { error: g.error }
  const { error } = await createAdminClient().rpc('delete_google_secret')
  if (error) return { error: error.message }
  await writeAuditLog(g.me.userId, 'google.key_deleted', 'integrations', 'google', {})
  revalidatePath('/settings')
  return { ok: 'Đã xóa khóa Google' }
}

/** Domain nào service account đọc được trong Search Console, và số property GA4 thấy được. */
export async function checkGoogle(): Promise<CheckResult> {
  const g = await requireAdmin()
  if (!g.ok) return { error: g.error }
  try {
    const sb = createAdminClient()
    const sa = await loadServiceAccount(sb)
    if (!sa) return { error: 'Chưa lưu khóa' }
    const client = { token: await getAccessToken(sa) }
    const out: CheckResult = { email: sa.client_email }
    try {
      const accessible = new Set((await listGscSites(client)).map(s => s.siteUrl))
      const { data } = await sb.from('domains').select('id, hostname, gsc_site_url').eq('status', 'active').order('hostname')
      const matched: string[] = [], missing: string[] = []
      for (const d of data ?? []) {
        const site = matchGscSite(d.hostname, d.gsc_site_url, accessible)
        if (!site) { missing.push(d.hostname); continue }
        matched.push(d.hostname)
        if (site !== d.gsc_site_url) await sb.from('domains').update({ gsc_site_url: site }).eq('id', d.id)
      }
      out.gsc = { matched, missing }
    } catch (e) { out.gsc = { matched: [], missing: [], error: message(e) } }
    try { out.ga4 = { properties: (await listGa4Properties(client)).length } } catch (e) { out.ga4 = { properties: 0, error: message(e) } }
    return out
  } catch (e) {
    return { error: message(e) }
  }
}

/** Auto-detect: gán property GA4 cho domain theo địa chỉ web stream. */
export async function autoDetectGa4(): Promise<SettingsState> {
  const g = await requireAdmin()
  if (!g.ok) return { error: g.error }
  try {
    const sb = createAdminClient()
    const sa = await loadServiceAccount(sb)
    if (!sa) return { error: 'Chưa lưu khóa service account' }
    const client = { token: await getAccessToken(sa) }
    const props = await listGa4Properties(client)
    const { data } = await sb.from('domains').select('hostname').eq('status', 'active')
    const known = (data ?? []).map(d => d.hostname as string)
    const end = lastDataDate(iso(new Date()))
    const mapping: Record<string, string[]> = {}
    let matched = 0
    for (const host of known) {
      const candidates = props.filter(p => p.hostnames.includes(host))
      if (!candidates.length) continue
      // Một web có thể được khai ở nhiều property: chọn nơi thật sự có sessions, hòa thì ưu tiên tên trùng web.
      const scored = await Promise.all(candidates.map(async p => {
        const sessions = candidates.length === 1 ? 0 : await ga4Daily(client, p.propertyId, [host, `www.${host}`], addDays(end, -27), end)
          .then(rows => rows.reduce((s, r) => s + r.values[0], 0)).catch(() => 0)
        const named = p.name.toLowerCase().includes(host.split('.')[0])
        return { id: p.propertyId, sessions, named }
      }))
      scored.sort((a, b) => b.sessions - a.sessions || Number(b.named) - Number(a.named))
      ;(mapping[scored[0].id] ??= []).push(host)
      matched++
    }
    if (!matched) return { error: `Thấy ${props.length} property nhưng không property nào có web stream trùng domain trong hệ thống` }
    return importGa4Mapping(JSON.stringify(mapping))
  } catch (e) {
    return { error: message(e) }
  }
}

/** Bỏ số mô phỏng, chuyển sang số thật rồi đồng bộ ngay. KHÔNG hoàn tác được (tạo lại số mô phỏng bằng seed:mock). */
export async function switchToLive(): Promise<SettingsState> {
  const g = await requireAdmin()
  if (!g.ok) return { error: g.error }
  const sb = createAdminClient()
  try {
    // Chỉ xóa khi chắc chắn nguồn thật dùng được: đăng nhập được và đọc được ít nhất một property GSC.
    const sa = await loadServiceAccount(sb)
    if (!sa) return { error: 'Chưa lưu khóa service account' }
    if (!(await listGscSites({ token: await getAccessToken(sa) })).length) {
      return { error: `Service account chưa được cấp quyền ở property nào. Thêm ${sa.client_email} vào Search Console trước.` }
    }
    for (const table of ['gsc_daily', 'gsc_queries', 'ga4_daily']) {
      const { error } = await sb.from(table).delete().eq('source', 'mock')
      if (error) return { error: `Xóa số mô phỏng thất bại ở ${table}: ${error.message}` }
    }
    await sb.from('alerts').delete().in('type', ['click_drop', 'position_drop'])
    const set = await sb.from('app_settings').upsert({ key: MODE_KEY, value: { mode: 'live' } }, { onConflict: 'key' })
    if (set.error) return { error: set.error.message }
    await writeAuditLog(g.me.userId, 'google.switch_live', 'app_settings', MODE_KEY, {})

    const out = await runSync(sb, { APP_ENV: process.env.APP_ENV, DATA_SOURCE: process.env.DATA_SOURCE })
    revalidatePath('/', 'layout')
    if (out.kind === 'rejected') return { error: `Đã chuyển sang số thật nhưng chưa đồng bộ được: ${out.reason}` }
    return { ok: `Đã chuyển sang số thật: ghi ${out.rowsUpserted} dòng${out.errors.length ? `, ${out.errors.length} domain lỗi` : ''}` }
  } catch (e) {
    revalidatePath('/', 'layout')
    return { error: message(e) }
  }
}
