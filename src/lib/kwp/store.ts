// Lưu trữ cho Keyword Research. `sb` PHẢI là client service role (key nằm trong Vault, bảng chỉ cho thành viên đọc).
import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { iso } from '../dates'
import { DEFAULT_DAILY_CREDITS } from './cost'
import { seedLabel } from './guard'
import type { KwpStore } from './service'
import type { KwpRow } from './types'

export const LIMIT_KEY = 'kwp_daily_credit_limit'
const PROVIDER = 'kwp'

const fail = (what: string, e: { message: string }): never => { throw new Error(`${what}: ${e.message}`) }

export async function loadKwpKey(sb: SupabaseClient): Promise<string | null> {
  const { data, error } = await sb.rpc('get_kwp_secret')
  if (error) return fail('Không đọc được API key (đã áp migration chưa?)', error)
  return typeof data === 'string' && data ? data : null
}

export async function saveKwpKey(sb: SupabaseClient, key: string): Promise<void> {
  const set = await sb.rpc('set_kwp_secret', { p_secret: key })
  if (set.error) fail('Không lưu được API key (đã áp migration chưa?)', set.error)
  const up = await sb.from('integrations').upsert(
    { provider: PROVIDER, status: 'ok', last_ok_at: new Date().toISOString(), last_error: null }, { onConflict: 'provider' })
  if (up.error) fail('Đã lưu key nhưng không ghi được trạng thái', up.error)
}

export async function removeKwpKey(sb: SupabaseClient): Promise<void> {
  const del = await sb.rpc('delete_kwp_secret')
  if (del.error) fail('Không xóa được API key', del.error)
  await sb.from('integrations').upsert({ provider: PROVIDER, status: 'not_configured', last_error: null }, { onConflict: 'provider' })
}

export async function getDailyLimit(sb: SupabaseClient): Promise<number> {
  const { data } = await sb.from('app_settings').select('value').eq('key', LIMIT_KEY).maybeSingle()
  const n = (data?.value as { credits?: unknown } | undefined)?.credits
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : DEFAULT_DAILY_CREDITS
}

export async function setDailyLimit(sb: SupabaseClient, credits: number): Promise<void> {
  const { error } = await sb.from('app_settings').upsert({ key: LIMIT_KEY, value: { credits } }, { onConflict: 'key' })
  if (error) fail('Không lưu được giới hạn ngày', error)
}

export async function creditsToday(sb: SupabaseClient, today = iso(new Date())): Promise<number> {
  const { data } = await sb.from('api_usage').select('credits').eq('provider', PROVIDER).eq('day', today).maybeSingle()
  return Number(data?.credits ?? 0)
}

export interface RunSummary { id: string; kind: 'ideas' | 'volume'; label: string; createdAt: string; credits: number }

/** 10 lần tìm gần nhất: chỉ nhãn, không kèm kết quả (kết quả mở riêng theo id). */
export async function listRuns(sb: SupabaseClient, limit = 10): Promise<RunSummary[]> {
  const { data, error } = await sb.from('kw_research_runs').select('id, kind, seed, credits_used, created_at')
    .like('kind', 'kwp_%').order('created_at', { ascending: false }).limit(limit)
  if (error) return []
  return (data ?? []).map(r => ({
    id: r.id as string, kind: r.kind === 'kwp_volume' ? 'volume' : 'ideas', label: seedLabel(r.seed as string),
    createdAt: r.created_at as string, credits: Number(r.credits_used ?? 0),
  }))
}

export async function loadRun(sb: SupabaseClient, id: string): Promise<{ kind: 'ideas' | 'volume'; rows: KwpRow[]; createdAt: string } | null> {
  const { data } = await sb.from('kw_research_runs').select('kind, result, created_at').eq('id', id).like('kind', 'kwp_%').maybeSingle()
  if (!data) return null
  const rows = (data.result as { rows?: KwpRow[] } | null)?.rows
  return { kind: data.kind === 'kwp_volume' ? 'volume' : 'ideas', rows: Array.isArray(rows) ? rows : [], createdAt: data.created_at as string }
}

export interface ResearchOverview { connected: boolean; dailyLimit: number; usedToday: number; runs: RunSummary[] }
export const NO_RESEARCH: ResearchOverview = { connected: false, dailyLimit: DEFAULT_DAILY_CREDITS, usedToday: 0, runs: [] }

/** Dữ liệu cho khối Keyword Research ở trang Keywords: các lượt đọc chạy song song, không giải mã key (chỉ xem trạng thái đã lưu). Lỗi (ví dụ chưa áp migration) thì coi như chưa kết nối. */
export async function researchOverview(sb: SupabaseClient): Promise<ResearchOverview> {
  try {
    const [integ, dailyLimit, usedToday, runs] = await Promise.all([
      sb.from('integrations').select('status').eq('provider', PROVIDER).maybeSingle(),
      getDailyLimit(sb), creditsToday(sb), listRuns(sb),
    ])
    return { connected: integ.data?.status === 'ok', dailyLimit, usedToday, runs }
  } catch {
    return NO_RESEARCH
  }
}

export function supabaseKwpStore(sb: SupabaseClient): KwpStore {
  return {
    getKey: () => loadKwpKey(sb),
    dailyLimit: () => getDailyLimit(sb),
    usedToday: () => creditsToday(sb),
    async findCached(kind, seed, sinceIso) {
      const { data } = await sb.from('kw_research_runs').select('id, result, created_at').eq('kind', kind).eq('seed', seed)
        .gte('created_at', sinceIso).order('created_at', { ascending: false }).limit(1).maybeSingle()
      const rows = (data?.result as { rows?: KwpRow[] } | undefined)?.rows
      return data && Array.isArray(rows) ? { id: data.id as string, createdAt: data.created_at as string, rows } : null
    },
    async recordUsage(credits) {
      const day = iso(new Date())
      const { data } = await sb.from('api_usage').select('calls, credits').eq('provider', PROVIDER).eq('day', day).maybeSingle()
      const { error } = await sb.from('api_usage').upsert(
        { provider: PROVIDER, day, calls: Number(data?.calls ?? 0) + 1, credits: Number(data?.credits ?? 0) + credits }, { onConflict: 'provider,day' })
      if (error) fail('Không ghi được mức dùng credit', error)
    },
    async saveRun({ kind, seed, rows, credits, userId }) {
      const { data, error } = await sb.from('kw_research_runs')
        .insert({ kind, seed, result: { rows }, credits_used: credits, created_by: userId }).select('id, created_at').single()
      if (error) return fail('Không lưu được kết quả', error)
      return { id: data.id as string, createdAt: data.created_at as string }
    },
  }
}
