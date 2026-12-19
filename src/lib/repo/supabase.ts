// Repo đọc từ Supabase Postgres bằng phiên người dùng (RLS có hiệu lực).
import { instrument } from '../perf'
import type { SupabaseClient } from '@supabase/supabase-js'
import { addDays, iso, lastDataDate } from '../dates'
import { missingFunction } from '../jobs/uptime-read'
import { barsFromHours, hourlyBars, rankRows, rankRowsFromSums, type HourRow, type RankRow } from '../keywords/view'
import type {
  AlertRow, AlertStatus, DataSourceKind, Domain, Ga4Day, GscDay, GscQueryRow, MemberRef, Severity, TaskFilter, TaskRow, UptimeCheck,
} from '../types'
import { hideMockForUnreachable, onlyListed } from '../visibility'
import type { Repo } from './types'

interface DomainDb { id: string; hostname: string; display_name: string; deployed_override: boolean | null; domain_groups: { slug: string; name: string } | null }
interface GscDb { source: string; domain_id: string; date: string; clicks: number; impressions: number; ctr: string | number; position: string | number }
interface QueryDb { source: string; date: string; query: string; clicks: number; impressions: number; ctr: string | number; position: string | number }
interface Ga4Db { source: string; domain_id: string; date: string; sessions: number; total_users: number; new_users: number; engaged_sessions: number; engagement_rate: string | number; avg_session_duration: string | number }
interface UptimeDb { domain_id: string; checked_at: string; status_code: number | null; ok: boolean; response_ms: number | null }
interface AlertDb { id: string; domain_id: string; type: string; severity: Severity; message: string; status: AlertRow['status']; created_at: string; period_start: string | null; period_end: string | null; acked_at: string | null; resolved_at: string | null; resolved_by: string | null }
interface TaskDb { id: string; domain_id: string; source: TaskRow['source']; alert_id: string | null; action_key: string | null; title: string; description: string; assignee_id: string | null; due_date: string | null; status: TaskRow['status']; result_note: string | null; done_on: string | null; created_at: string }
interface KeywordRankDb { domain_id: string; query: string; cur_clicks: number | string; cur_impressions: number | string; cur_pos_weighted: number | string; prev_impressions: number | string; prev_pos_weighted: number | string; mock_only: boolean }
const ALERT_COLS = 'id, domain_id, type, severity, message, status, created_at, period_start, period_end, acked_at, resolved_at, resolved_by'
const TASK_COLS = 'id, domain_id, source, alert_id, action_key, title, description, assignee_id, due_date, status, result_note, done_on, created_at'

const PAGE = 1000 // PostgREST mặc định chỉ trả 1000 dòng mỗi lần
const PARALLEL_PAGES = 4

async function fetchAll<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const page = async (i: number) => {
    const { data, error } = await build(i * PAGE, (i + 1) * PAGE - 1)
    if (error) throw new Error(error.message)
    return data ?? []
  }
  const out = await page(0)
  if (out.length < PAGE) return out
  // Bảng lớn: lấy tiếp nhiều trang cùng lúc (thứ tự sắp xếp cố định nên không lẫn dòng).
  for (let next = 1; ; next += PARALLEL_PAGES) {
    const batch = await Promise.all(Array.from({ length: PARALLEL_PAGES }, (_, i) => page(next + i)))
    for (const rows of batch) {
      out.push(...rows)
      if (rows.length < PAGE) return out
    }
  }
}

/** Đọc hết một hàm/bảng phân trang; trả lỗi (không ném) để nơi gọi quyết định lùi về cách cũ khi hàm chưa có. */
async function rpcRows<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string; code?: string } | null }>):
  Promise<{ ok: true; rows: T[] } | { ok: false; error: { message: string; code?: string } }> {
  const first = await build(0, PAGE - 1)
  if (first.error) return { ok: false, error: first.error }
  const rows = first.data ?? []
  for (let from = PAGE; rows.length === from; from += PAGE) {
    const next = await build(from, from + PAGE - 1)
    if (next.error) return { ok: false, error: next.error }
    rows.push(...(next.data ?? []))
  }
  return { ok: true, rows }
}

/** Một Repo sống trong một lần mở trang: layout và trang hỏi cùng một thứ thì chỉ đọc một lần, kể cả khi hỏi song song. */
export function createSupabaseRepo(sb: SupabaseClient, now = new Date()): Repo {
  const end = lastDataDate(iso(now))
  const memo = new Map<string, Promise<unknown>>()
  function once<A extends unknown[], R>(name: string, fn: (...args: A) => Promise<R>): (...args: A) => Promise<R> {
    return (...args) => {
      const key = name + JSON.stringify(args)
      let hit = memo.get(key) as Promise<R> | undefined
      if (!hit) memo.set(key, hit = fn(...args))
      return hit
    }
  }

  /** Đọc theo khoảng ngày: nếu đã có (đang chạy hoặc xong) một lần đọc bao trọn khoảng và phạm vi domain thì lọc từ đó, không hỏi DB lại. */
  function ranged<R extends { hostname: string; date: string }>(
    read: (from: string, to: string, hostname?: string) => Promise<R[]>,
  ): (from: string, to: string, hostname?: string) => Promise<R[]> {
    const entries: { hostname?: string; from: string; to: string; rows: Promise<R[]> }[] = []
    return (from, to, hostname) => {
      const hit = entries.find(e => (e.hostname === undefined || e.hostname === hostname) && e.from <= from && e.to >= to)
      if (hit) {
        return hit.from === from && hit.to === to && hit.hostname === hostname
          ? hit.rows
          : hit.rows.then(rows => rows.filter(r => r.date >= from && r.date <= to && (!hostname || r.hostname === hostname)))
      }
      const entry = { hostname, from, to, rows: read(from, to, hostname) }
      entries.push(entry)
      entry.rows.catch(() => { const i = entries.indexOf(entry); if (i >= 0) entries.splice(i, 1) })
      return entry.rows
    }
  }

  const domainRows = once('domainRows', async () => {
    const { data, error } = await sb
      .from('domains')
      .select('id, hostname, display_name, deployed_override, domain_groups(slug, name)')
      .eq('status', 'active')
      .order('hostname')
    if (error) throw new Error(error.message)
    return ((data ?? []) as unknown as DomainDb[]).map(r => ({
      id: r.id,
      domain: {
        hostname: r.hostname, displayName: r.display_name,
        groupSlug: r.domain_groups?.slug ?? '', groupName: r.domain_groups?.name ?? '',
        deployedOverride: r.deployed_override,
      } satisfies Domain,
    }))
  })
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  const directory = once('directory', async () => {
    const { data, error } = await sb.rpc('member_directory')
    if (error) throw new Error(error.message)
    return new Map(((data ?? []) as { id: string; email: string }[]).map(m => [m.id, m.email]))
  })
  function alertRow(r: AlertDb, map: Map<string, string>): AlertRow {
    return {
      id: r.id, hostname: map.get(r.domain_id) ?? '?', type: r.type, severity: r.severity as Severity,
      message: r.message, status: r.status, createdAt: r.created_at,
      periodStart: r.period_start ?? undefined, periodEnd: r.period_end ?? undefined,
      ackedAt: r.acked_at ?? undefined, resolvedAt: r.resolved_at ?? undefined,
      resolvedByPerson: r.status === 'resolved' ? r.resolved_by !== null : undefined,
    }
  }
  const idToHost = async () => new Map((await domainRows()).map(r => [r.id, r.domain.hostname]))
  const hostToId = async (h: string) => (await domainRows()).find(r => r.domain.hostname === h)?.id
  const toCheck = (hostname: string, r: Omit<UptimeDb, 'domain_id'>): UptimeCheck => ({
    hostname, checkedAt: r.checked_at, statusCode: r.status_code, ok: r.ok, responseMs: r.response_ms,
  })

  // Lần đo mới nhất của mỗi domain trong một truy vấn (mỗi domain đúng một dòng, không tải cả lịch sử).
  const lastChecks = once('lastChecks', async (days: number, okOnly?: boolean) => {
    const since = new Date(now.getTime() - days * 86400000).toISOString()
    let q = sb.from('domains').select('id, hostname, uptime_checks(checked_at, status_code, ok, response_ms)')
      .eq('status', 'active').gte('uptime_checks.checked_at', since)
      .order('checked_at', { referencedTable: 'uptime_checks', ascending: false })
      .limit(1, { referencedTable: 'uptime_checks' })
    if (okOnly) q = q.eq('uptime_checks.ok', true)
    const { data, error } = await q
    if (error) throw new Error(error.message)
    return new Map(((data ?? []) as unknown as { hostname: string; uptime_checks: Omit<UptimeDb, 'domain_id'>[] | null }[])
      .flatMap(d => (d.uptime_checks?.[0] ? [[d.hostname, toCheck(d.hostname, d.uptime_checks[0])] as const] : [])))
  })

  // Web không truy cập được ở lần kiểm tra thật gần nhất (trong 30 ngày): không hiện số mô phỏng của nó.
  // Chỉ phải hỏi khi trong kết quả có dòng mô phỏng.
  async function visible<T extends { domain_id: string; source: string }>(rows: T[]): Promise<T[]> {
    if (!rows.some(r => r.source === 'mock')) return rows
    const [last, domains] = await Promise.all([lastChecks(30), domainRows()])
    const down = domains.filter(d => last.get(d.domain.hostname)?.ok === false)
    return hideMockForUnreachable(rows, new Set(down.map(d => d.id)))
  }

  const repo: Repo = {
    dataEnd: () => end,

    async sourceKind(): Promise<DataSourceKind> {
      // Chỉ cần biết có hay không, không cần đếm.
      const { data } = await sb.from('gsc_daily').select('domain_id').eq('source', 'mock').limit(1)
      return data?.length ? 'mock' : 'live'
    },

    listDomains: async () => (await domainRows()).map(r => r.domain),

    async gscDaily(from, to, hostname) {
      const id = hostname ? await hostToId(hostname) : undefined
      if (hostname && !id) return []
      const [map, rows] = await Promise.all([idToHost(), fetchAll<GscDb>((a, b) => {
        let q = sb.from('gsc_daily').select('domain_id, date, clicks, impressions, ctr, position, source')
          .gte('date', from).lte('date', to).order('date').order('domain_id').range(a, b)
        if (id) q = q.eq('domain_id', id)
        return q
      })])
      return (await visible(onlyListed(rows, map))).map<GscDay>(r => ({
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
      return (await visible(rows.map(r => ({ ...r, domain_id: id })))).map<GscQueryRow>(r => ({
        hostname, date: r.date, query: r.query, clicks: r.clicks, impressions: r.impressions,
        ctr: Number(r.ctr), position: Number(r.position),
      }))
    },

    async ga4Daily(from, to, hostname) {
      const id = hostname ? await hostToId(hostname) : undefined
      if (hostname && !id) return []
      const [map, rows] = await Promise.all([idToHost(), fetchAll<Ga4Db>((a, b) => {
        let q = sb.from('ga4_daily')
          .select('domain_id, date, sessions, total_users, new_users, engaged_sessions, engagement_rate, avg_session_duration, source')
          .gte('date', from).lte('date', to).order('date').order('domain_id').range(a, b)
        if (id) q = q.eq('domain_id', id)
        return q
      })])
      return (await visible(onlyListed(rows, map))).map<Ga4Day>(r => ({
        hostname: map.get(r.domain_id)!, date: r.date, sessions: r.sessions, totalUsers: r.total_users,
        newUsers: r.new_users, engagedSessions: r.engaged_sessions,
        engagementRate: Number(r.engagement_rate), avgSessionDuration: Number(r.avg_session_duration),
      }))
    },

    async keywordRanks(endDate, hostname) {
      const id = hostname ? await hostToId(hostname) : undefined
      if (hostname && !id) return new Map()
      const [map, res] = await Promise.all([idToHost(), rpcRows<KeywordRankDb>((a, b) => sb.rpc('keyword_ranks', { p_end: endDate, p_domain: id ?? null }).range(a, b))])
      if (!res.ok) {
        if (!missingFunction(res.error)) throw new Error(res.error.message)
        // Chưa áp migration: đọc dòng thô theo từng web như trước.
        const hosts = hostname ? [hostname] : [...map.values()]
        return new Map(await Promise.all(hosts.map(async h => [h, rankRows(await repo.gscQueries(h, addDays(endDate, -13), endDate), endDate)] as const)))
      }
      // Dòng chỉ có số mô phỏng của web không truy cập được thì ẩn (như `visible`).
      let rows = res.rows.filter(r => map.has(r.domain_id))
      if (rows.some(r => r.mock_only)) {
        const [last, domains] = await Promise.all([lastChecks(30), domainRows()])
        const down = new Set(domains.filter(d => last.get(d.domain.hostname)?.ok === false).map(d => d.id))
        rows = rows.filter(r => !(r.mock_only && down.has(r.domain_id)))
      }
      const byHost = new Map<string, KeywordRankDb[]>()
      for (const r of rows) { const h = map.get(r.domain_id)!; byHost.set(h, [...(byHost.get(h) ?? []), r]) }
      return new Map<string, RankRow[]>([...byHost].map(([h, list]) => [h, rankRowsFromSums(list.map(r => ({
        query: r.query, curClicks: Number(r.cur_clicks), curImpressions: Number(r.cur_impressions), curPosWeighted: Number(r.cur_pos_weighted),
        prevImpressions: Number(r.prev_impressions), prevPosWeighted: Number(r.prev_pos_weighted),
      })))]))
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
      return onlyListed(rows, map).map(r => toCheck(map.get(r.domain_id)!, r))
    },

    lastChecks,

    async uptimeBars() {
      const map = await idToHost()
      const { data, error } = await sb.rpc('uptime_hourly', { p_hours: 24 }).range(0, PAGE - 1)
      if (error) {
        if (!missingFunction(error)) throw new Error(error.message)
        // Chưa áp migration: gộp từ dòng thô.
        const byHost = new Map<string, UptimeCheck[]>()
        for (const c of await repo.uptime(undefined, 1)) byHost.set(c.hostname, [...(byHost.get(c.hostname) ?? []), c])
        return new Map([...byHost].map(([h, list]) => [h, hourlyBars(list, now.getTime())]))
      }
      const rows = new Map<string, HourRow[]>()
      for (const x of (data ?? []) as { domain_id: string; hours_ago: number; checks: number; failed: number; avg_ms: number | null }[]) {
        const host = map.get(x.domain_id)
        if (host) rows.set(host, [...(rows.get(host) ?? []), { hoursAgo: x.hours_ago, checks: x.checks, failed: x.failed, avgMs: x.avg_ms }])
      }
      return new Map([...rows].map(([h, list]) => [h, barsFromHours(list)]))
    },

    async recentUptime(hostname, limit) {
      const id = await hostToId(hostname)
      if (!id) return []
      const since = new Date(now.getTime() - 30 * 86400000).toISOString()
      const { data, error } = await sb.from('uptime_checks').select('checked_at, status_code, ok, response_ms')
        .eq('domain_id', id).gte('checked_at', since).order('checked_at', { ascending: false }).limit(limit)
      if (error) throw new Error(error.message)
      return ((data ?? []) as Omit<UptimeDb, 'domain_id'>[]).reverse().map(r => toCheck(hostname, r))
    },

    async alerts(statuses: AlertStatus[] = ['open', 'acked']) {
      // Truy vấn chạy cùng lúc với danh sách domain; join `domains` thay cho `in(domain_id, …)` để không phải đợi.
      const [map, { data, error }] = await Promise.all([
        idToHost(),
        sb.from('alerts').select(`${ALERT_COLS}, domains!inner(status)`)
          .in('status', statuses).eq('domains.status', 'active').order('created_at', { ascending: false }).limit(300),
      ])
      if (error) throw new Error(error.message)
      return onlyListed((data ?? []) as unknown as AlertDb[], map).map(r => alertRow(r, map))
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
      const { data } = await sb.from('sync_runs').select('finished_at').in('status', ['success', 'partial'])
        .order('finished_at', { ascending: false }).limit(1)
      return data?.[0]?.finished_at ?? null
    },
  }

  return instrument({
    ...repo,
    sourceKind: once('sourceKind', repo.sourceKind),
    gscDaily: ranged(repo.gscDaily),
    gscQueries: once('gscQueries', repo.gscQueries),
    ga4Daily: ranged(repo.ga4Daily),
    uptime: once('uptime', repo.uptime),
    uptimeBars: once('uptimeBars', repo.uptimeBars),
    keywordRanks: once('keywordRanks', repo.keywordRanks),
    recentUptime: once('recentUptime', repo.recentUptime),
    alerts: once('alerts', repo.alerts),
    lastSync: once('lastSync', repo.lastSync),
  }, 'repo')
}
