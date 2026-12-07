'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { isPropertyId, parseMapping, type Mapping } from '@/lib/settings/ga4-map'
import { createClient } from '@/lib/supabase/server'
import { writeAuditLog } from '@/lib/users/admin-api'
import { requireAdmin } from '@/lib/users/session'
import type { SettingsState } from '../actions'

/** Gộp (merge) vào mapping hiện có; domain đã gán chỗ khác sẽ chuyển sang property mới. Ghi bằng phiên Admin (RLS). */
async function apply(mapping: Mapping): Promise<SettingsState> {
  const g = await requireAdmin()
  if (!g.ok) return { error: g.error }
  const sb = await createClient()
  const { data: domains, error } = await sb.from('domains').select('id, hostname')
  if (error) return { error: error.message }
  const idOf = new Map((domains ?? []).map(d => [d.hostname as string, d.id as string]))

  const unknown = Object.values(mapping).flat().filter(h => !idOf.has(h))
  const known = Object.entries(mapping).map(([pid, hosts]) => [pid, hosts.filter(h => idOf.has(h))] as const).filter(([, h]) => h.length)
  if (!known.length) return { error: `Không domain nào có trong hệ thống: ${unknown.join(', ')}` }

  const up = await sb.from('ga4_properties')
    .upsert(known.map(([property_id]) => ({ property_id, display_name: `GA4 ${property_id}` })), { onConflict: 'property_id', ignoreDuplicates: true })
  if (up.error) return { error: up.error.message }
  const { data: props, error: pe } = await sb.from('ga4_properties').select('id, property_id').in('property_id', known.map(([p]) => p))
  if (pe) return { error: pe.message }
  const propId = new Map((props ?? []).map(p => [p.property_id as string, p.id as string]))

  const rows = known.flatMap(([pid, hosts]) => hosts.map(h => ({ property_id: propId.get(pid)!, domain_id: idOf.get(h)! })))
  const link = await sb.from('ga4_property_domains').upsert(rows, { onConflict: 'domain_id' }).select('domain_id')
  if (link.error) return { error: link.error.message }

  await writeAuditLog(g.me.userId, 'ga4.map', 'ga4_properties', 'bulk', { properties: known.length, domains: rows.length })
  revalidatePath('/settings')
  return { ok: `Đã gán ${rows.length} domain vào ${known.length} property${unknown.length ? `. Bỏ qua (chưa có trong hệ thống): ${unknown.join(', ')}` : ''}` }
}

export async function addGa4Mapping(propertyId: string, hostnames: string[]): Promise<SettingsState> {
  const id = String(propertyId).trim()
  if (!isPropertyId(id)) return { error: 'Property ID là dãy số, ví dụ 123456789' }
  const hosts = z.array(z.string().max(253)).min(1).max(100).safeParse(hostnames)
  if (!hosts.success) return { error: 'Chọn ít nhất một domain' }
  return apply({ [id]: hosts.data })
}

export async function importGa4Mapping(text: string): Promise<SettingsState> {
  if (String(text).length > 20_000) return { error: 'JSON quá dài' }
  const p = parseMapping(String(text))
  return 'error' in p ? p : apply(p.value)
}

export async function removeGa4Domain(hostname: string): Promise<SettingsState> {
  const g = await requireAdmin()
  if (!g.ok) return { error: g.error }
  const sb = await createClient()
  const { data: d } = await sb.from('domains').select('id').eq('hostname', String(hostname)).maybeSingle()
  if (!d) return { error: 'Không tìm thấy domain' }
  const { data, error } = await sb.from('ga4_property_domains').delete().eq('domain_id', d.id).select('domain_id')
  if (error) return { error: error.message }
  if (!data?.length) return { error: 'Domain chưa được gán property nào' }
  await writeAuditLog(g.me.userId, 'ga4.unmap', 'domain', d.id, { hostname })
  revalidatePath('/settings')
  return { ok: `Đã gỡ ${hostname} khỏi property GA4` }
}
