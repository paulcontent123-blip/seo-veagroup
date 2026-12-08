// Repo đọc từ Supabase Postgres bằng phiên người dùng (RLS có hiệu lực).
import type { SupabaseClient } from '@supabase/supabase-js'
import { iso, lastDataDate } from '../dates'
import type {
  AlertRow, AlertStatus, DataSourceKind, Domain, Ga4Day, GscDay, GscQueryRow, MemberRef, Severity, TaskFilter, TaskRow, UptimeCheck,
} from '../types'
import { hideMockForUnreachable, onlyListed, unreachableIds, type Check } from '../visibility'
import type { Repo } from './types'

interface DomainDb { id: string; hostname: string; display_name: string; deployed_override: boolean | null; domain_groups: { slug: string; name: string } | null }
interface GscDb { source: string; domain_id: string; date: string; clicks: number; impressions: number; ctr: string | number; position: string | number }
interface QueryDb { source: string; date: string; query: string; clicks: number; impressions: number; ctr: string | number; position: string | number }
interface Ga4Db { source: string; domain_id: string; date: string; sessions: number; total_users: number; new_users: number; engaged_sessions: number; engagement_rate: string | number; avg_session_duration: string | number }
interface UptimeDb { domain_id: string; checked_at: string; status_code: number | null; ok: boolean; response_ms: number | null }
interface AlertDb { id: string; domain_id: string; type: string; severity: Severity; message: string; status: AlertRow['status']; created_at: string; period_start: string | null; period_end: string | null; acked_at: string | null; resolved_at: string | null; resolved_by: string | null }
interface TaskDb { id: string; domain_id: string; source: TaskRow['source']; alert_id: string | null; action_key: string | null; title: string; description: string; assignee_id: string | null; due_date: string | null; status: TaskRow['status']; result_note: string | null; done_on: string | null; created_at: string }
const ALERT_COLS = 'id, domain_id, type, severity, message, status, created_at, period_start, period_end, acked_at, resolved_at, resolved_by'
const TASK_COLS = 'id, domain_id, source, alert_id, action_key, title, description, assignee_id, due_date, status, result_note, done_on, created_at'

const PAGE = 1000 // PostgREST mặc định chỉ trả 1000 dòng mỗi lần

async function fetchAll<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1)
    if (error) throw new Error(error.message)
    out.push(...(data ?? []))
    if (!data || data.length < PAGE) break
  }
  return out
}

export function createSupabaseRepo(sb: SupabaseClient, now = new Date()): Repo {
  const end = lastDataDate(iso(now))
  let domainCache: { id: string; domain: Domain }[] | null = null

  async function domainRows() {
    if (domainCache) return domainCache
    const { data, error } = await sb
      .from('domains')
      .select('id, hostname, display_name, deployed_override, domain_groups(slug, name)')
      .eq('status', 'active')
      .order('hostname')
    if (error) throw new Error(error.message)
    domainCache = ((data ?? []) as unknown as DomainDb[]).map(r => ({
      id: r.id,
      domain: {
        hostname: r.hostname, displayName: r.display_name,
        groupSlug: r.domain_groups?.slug ?? '', groupName: r.domain_groups?.name ?? '',
        deployedOverride: r.deployed_override,
      } satisfies Domain,
    }))
    return domainCache
  }
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  let directoryCache: Map<string, string> | null = null
  async function directory() {
    if (directoryCache) return directoryCache
    const { data, error } = await sb.rpc('member_directory')
    if (error) throw new Error(error.message)
    directoryCache = new Map(((data ?? []) as { id: string; email: string }[]).map(m => [m.id, m.email]))
    return directoryCache
  }
  function alertRow(r: AlertDb, map: Map<string, string>): AlertRow {
    return {
      id: r.id, hostname: map.get(r.domain_id) ?? '?', type: r.type, severity: r.severity as Severity,
      message: r.message, status: r.status, createdAt: r.created_at,
      periodStart: r.period_start ?? undefined, periodEnd: r.period_end ?? undefined,
      ackedAt: r.acked_at ?? undefined, resolvedAt: r.resolved_at ?? undefined,
      resolvedByPerson: r.status === 'resolved' ? r.resolved_by !== null : undefined,
    }
  }
  // Web không truy cập được ở lần kiểm tra thật gần nhất (trong 30 ngày): không hiện số mô phỏng của nó.
  let unreachableCache: Promise<Set<string>> | null = null
  const unreachable = () => (unreachableCache ??= (async () => {
    const since = new Date(now.getTime() - 30 * 86400000).toISOString()
    const { data, error } = await sb.from('uptime_checks').select('domain_id, ok, checked_at')
      .gte('checked_at', since).order('checked_at', { ascending: false }).limit(1000)
    if (error) throw new Error(error.message)
    return unreachableIds((data ?? []) as Check[])
  })())
  const idToHost = async () => new Map((await domainRows()).map(r => [r.id, r.domain.hostname]))
  const hostToId = async (h: string) => (await domainRows()).find(r => r.domain.hostname === h)?.id

  return {
    dataEnd: () => end,

    async sourceKind(): Promise<DataSourceKind> {
      const { count } = await sb.from('gsc_daily').select('domain_id', { count: 'exact', head: true }).eq('source', 'mock')
      return (count ?? 0) > 0 ? 'mock' : 'live'
    },

    listDomains: async () => (await domainRows()).map(r => r.domain),

    async gscDaily(from, to, hostname) {
      const map = await idToHost()
      const id = hostname ? await hostToId(hostname) : undefined
      if (hostname && !id) return []
      const rows = await fetchAll<GscDb>((a, b) => {
        let q = sb.from('gsc_daily').select('domain_id, date, clicks, impressions, ctr, position, source')
          .gte('date', from).lte('date', to).order('date').order('domain_id').range(a, b)
        if (id) q = q.eq('domain_id', id)
        return q
      })
      return hideMockForUnreachable(onlyListed(rows, map), await unreachable()).map<GscDay>(r => ({
        hostname: map.get(r.domain_id)!, date: r.date, clicks: r.clicks, impressions: r.impressions,
        ctr: Number(r.ctr), position: Number(r.position),
      }))
    },

    async gscQueries(hostname, from, to) {
      const id = await hostToId(hostname)
      if (!id) return []
      const rows = await fetchAll<QueryDb>((a, b) =>
        sb.from('gsc_queries').select('date, query, clicks, impressions, ctr, position, source')
          .eq('domain_id', id).gte('date', from).lte('date', to).order('date').order('query').range(a, b))
      return hideMockForUnreachable(rows.map(r => ({ ...r, domain_id: id })), await unreachable()).map<GscQueryRow>(r => ({
        hostname, date: r.date, query: r.query, clicks: r.clicks, impressions: r.impressions,
        ctr: Number(r.ctr), position: Number(r.position),
      }))
    },

    async ga4Daily(from, to, hostname) {
      const map = await idToHost()
      const id = hostname ? await hostToId(hostname) : undefined
      if (hostname && !id) return []
      const rows = await fetchAll<Ga4Db>((a, b) => {
        let q = sb.from('ga4_daily')
          .select('domain_id, date, sessions, total_users, new_users, engaged_sessions, engagement_rate, avg_session_duration, source')
          .gte('date', from).lte('date', to).order('date').order('domain_id').range(a, b)
        if (id) q = q.eq('domain_id', id)
        return q
      })
      return hideMockForUnreachable(onlyListed(rows, map), await unreachable()).map<Ga4Day>(r => ({
        hostname: map.get(r.domain_id)!, date: r.date, sessions: r.sessions, totalUsers: r.total_users,
        newUsers: r.new_users, engagedSessions: r.engaged_sessions,
        engagementRate: Number(r.engagement_rate), avgSessionDuration: Number(r.avg_session_duration),
      }))
    },

    async uptime(hostname, days = 3) {
      const map = await idToHost()
      const id = hostname ? await hostToId(hostname) : undefined
      if (hostname && !id) return []
      const since = new Date(now.getTime() - days * 86400000).toISOString()
      const rows = await fetchAll<UptimeDb>((a, b) => {
        let q = sb.from('uptime_checks').select('domain_id, checked_at, status_code, ok, response_ms')
          .gte('checked_at', since).order('checked_at').range(a, b)
        if (id) q = q.eq('domain_id', id)
        return q
      })
      return onlyListed(rows, map).map<UptimeCheck>(r => ({
        hostname: map.get(r.domain_id)!, checkedAt: r.checked_at, statusCode: r.status_code,
        ok: r.ok, responseMs: r.response_ms,
      }))
    },

    async alerts(statuses: AlertStatus[] = ['open', 'acked']) {
      const map = await idToHost()
      const { data, error } = await sb.from('alerts').select(ALERT_COLS)
        .in('status', statuses).in('domain_id', [...map.keys()]).order('created_at', { ascending: false }).limit(300)
      if (error) throw new Error(error.message)
      return ((data ?? []) as AlertDb[]).map(r => alertRow(r, map))
    },

    async alertById(id) {
      if (!UUID.test(id)) return null
      const map = await idToHost()
      const { data, error } = await sb.from('alerts').select(ALERT_COLS).eq('id', id).maybeSingle()
      if (error) throw new Error(error.message)
      return data && map.has((data as AlertDb).domain_id) ? alertRow(data as AlertDb, map) : null
    },

    tasksSupported: true,

    async tasks(filter: TaskFilter = {}) {
      const rows = await domainRows()
      const byId = new Map(rows.map(r => [r.id, r.domain]))
      let q = sb.from('tasks').select(TASK_COLS).order('created_at', { ascending: false }).limit(500)
      if (filter.assigneeId) q = q.eq('assignee_id', filter.assigneeId)
      if (filter.statuses?.length) q = q.in('status', filter.statuses)
      if (filter.hostname) {
        const id = await hostToId(filter.hostname)
        if (!id) return []
        q = q.eq('domain_id', id)
      }
      const [{ data, error }, members] = await Promise.all([q, directory()])
      if (error) throw new Error(error.message)
      return ((data ?? []) as TaskDb[]).flatMap<TaskRow>(r => {
        const d = byId.get(r.domain_id)
        if (!d) return []
        return [{
          id: r.id, hostname: d.hostname, displayName: d.displayName, source: r.source, alertId: r.alert_id,
          actionKey: r.action_key, title: r.title, description: r.description, assigneeId: r.assignee_id,
          assigneeEmail: r.assignee_id ? members.get(r.assignee_id) ?? null : null,
          dueDate: r.due_date, status: r.status, resultNote: r.result_note, doneOn: r.done_on, createdAt: r.created_at,
        }]
      })
    },

    async openTaskCount(assigneeId) {
      const { count } = await sb.from('tasks').select('id', { count: 'exact', head: true })
        .eq('assignee_id', assigneeId).in('status', ['open', 'in_progress'])
      return count ?? 0
    },

    async members() {
      return [...(await directory())].map<MemberRef>(([id, email]) => ({ id, email }))
    },

    async lastSync() {
      const { data } = await sb.from('sync_runs').select('finished_at').eq('status', 'success')
        .order('finished_at', { ascending: false }).limit(1)
      return data?.[0]?.finished_at ?? null
    },
  }
}
