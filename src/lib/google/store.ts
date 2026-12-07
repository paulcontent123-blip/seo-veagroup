// Khóa service account nằm trong Supabase Vault; chỉ service role gọi được các hàm này.
// `sb` PHẢI là client service role.
import type { SupabaseClient } from '@supabase/supabase-js'
import { createLiveProvider, matchGscSite } from '../providers/live'
import type { DataProvider } from '../providers/types'
import { listGscSites } from './api'
import { getAccessToken, parseServiceAccount, type ServiceAccount } from './auth'

export const MODE_KEY = 'data_source'

export async function loadServiceAccount(sb: SupabaseClient): Promise<ServiceAccount | null> {
  const { data, error } = await sb.rpc('get_google_secret')
  if (error) throw new Error(`Không đọc được khóa Google: ${error.message}`)
  if (!data) return null
  const p = parseServiceAccount(data as string)
  return 'error' in p ? null : p.value
}

export async function loadMode(sb: SupabaseClient): Promise<'mock' | 'live'> {
  const { data } = await sb.from('app_settings').select('value').eq('key', MODE_KEY).maybeSingle()
  return (data?.value as { mode?: string } | undefined)?.mode === 'live' ? 'live' : 'mock'
}

/** Dựng nguồn dữ liệu thật: token, property GSC đọc được và mapping GA4 hiện có. */
export async function buildLiveProvider(sb: SupabaseClient): Promise<DataProvider> {
  const sa = await loadServiceAccount(sb)
  if (!sa) throw new Error('Chưa lưu khóa service account ở Settings')
  const client = { token: await getAccessToken(sa) }
  const accessible = new Set((await listGscSites(client)).map(s => s.siteUrl))

  const [domains, links] = await Promise.all([
    sb.from('domains').select('hostname, gsc_site_url').eq('status', 'active'),
    sb.from('ga4_property_domains').select('ga4_properties(property_id), domains(hostname)'),
  ])
  if (domains.error || links.error) throw new Error((domains.error ?? links.error)!.message)

  const gscSite = new Map<string, string>()
  for (const d of domains.data ?? []) {
    const site = matchGscSite(d.hostname as string, d.gsc_site_url as string | null, accessible)
    if (site) gscSite.set(d.hostname as string, site)
  }
  const ga4Property = new Map<string, string>()
  for (const l of links.data ?? []) {
    const pid = (l.ga4_properties as unknown as { property_id: string } | null)?.property_id
    const host = (l.domains as unknown as { hostname: string } | null)?.hostname
    if (pid && host) ga4Property.set(host, pid)
  }
  return createLiveProvider(client, { gscSite, ga4Property })
}
