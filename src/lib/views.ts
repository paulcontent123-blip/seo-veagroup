// Dựng dữ liệu hiển thị từ Repo (phía server). Giao diện gọi các hàm này, không tự tính.
import { inRange, pctChange, previousPeriod, summarize } from './aggregate'
import type { Period } from './period'
import { isDeployed } from './rules/deployed'
import type { Repo } from './repo/types'
import type { Domain, PeriodSummary } from './types'

export interface DomainRow {
  domain: Domain
  cur: PeriodSummary
  prev: PeriodSummary
  clicksDelta: number | null
  hasData: boolean
  /** Tổng sessions GA4 trong kỳ; null nếu không có dữ liệu GA4. */
  sessions: number | null
  /** Tổng người dùng GA4 (cộng theo ngày) trong kỳ; null nếu không có dữ liệu GA4. */
  users: number | null
  deployed: boolean
  /** Lần kiểm tra uptime gần nhất thất bại. */
  unreachable: boolean
}

/** `span`: khoảng rộng hơn mà trang cũng cần (biểu đồ), để số liệu chỉ đọc một lần cho cả hai. */
/** Quá ngần này giờ không đồng bộ được thì cảnh báo trên giao diện (lịch chạy mỗi ngày). */
export const STALE_SYNC_HOURS = 36
export const syncIsStale = (last: string | null, now = Date.now()) => !last || now - Date.parse(last) > STALE_SYNC_HOURS * 3_600_000

export type Connection = 'connected' | 'gsc' | 'ga4' | 'none'
/** Thứ tự nhóm khi hiển thị, kèm nhãn. */
export const CONNECTIONS: [Connection, string][] = [['connected', 'Đã kết nối'], ['gsc', 'Chỉ GSC'], ['ga4', 'Chỉ GA4'], ['none', 'Chưa kết nối']]
export const connectionOf = (r: Pick<DomainRow, 'hasData' | 'sessions'>): Connection =>
  r.hasData ? (r.sessions !== null ? 'connected' : 'gsc') : r.sessions !== null ? 'ga4' : 'none'

/** Đã kết nối (đủ GSC và GA4) → Chỉ GSC → Chỉ GA4 → Chưa kết nối. Trong nhóm: clicks, rồi sessions giảm dần; web không truy cập được xuống cuối; rồi theo tên. */
export function sortByConnection(rows: DomainRow[]): DomainRow[] {
  const rank = (r: DomainRow) => CONNECTIONS.findIndex(([c]) => c === connectionOf(r))
  return [...rows].sort((a, b) => rank(a) - rank(b)
    || b.cur.clicks - a.cur.clicks
    || (b.sessions ?? 0) - (a.sessions ?? 0)
    || Number(a.unreachable) - Number(b.unreachable)
    || a.domain.displayName.localeCompare(b.domain.displayName, 'vi'))
}

/** `hostname`: chỉ dựng dòng của một web (đọc số liệu của riêng web đó). */
export async function loadDomainRows(repo: Repo, period: Period, span?: { from: string; to: string }, hostname?: string): Promise<DomainRow[]> {
  const prev = previousPeriod(period.from, period.to)
  const [all, gsc, lastOf, ga4] = await Promise.all([
    repo.listDomains(),
    repo.gscDaily(span?.from ?? prev.from, span?.to ?? period.to, hostname),
    repo.lastChecks(30),   // 30 ngày để trạng thái không mất khi lâu chưa kiểm tra
    repo.ga4Daily(span?.from ?? period.from, span?.to ?? period.to, hostname),
  ])
  const domains = hostname ? all.filter(d => d.hostname === hostname) : all
  const gscOf = new Map<string, typeof gsc>()
  for (const r of gsc) { const list = gscOf.get(r.hostname); if (list) list.push(r); else gscOf.set(r.hostname, [r]) }
  const sessionsOf = new Map<string, number>()
  const usersOf = new Map<string, number>()
  for (const r of inRange(ga4, period.from, period.to)) {
    sessionsOf.set(r.hostname, (sessionsOf.get(r.hostname) ?? 0) + r.sessions)
    usersOf.set(r.hostname, (usersOf.get(r.hostname) ?? 0) + r.totalUsers)
  }
  return domains.map(domain => {
    const mine = gscOf.get(domain.hostname) ?? []
    const cur = summarize(inRange(mine, period.from, period.to))
    const pv = summarize(inRange(mine, prev.from, prev.to))
    const last = lastOf.get(domain.hostname) ?? null
    const hasData = cur.days > 0
    return {
      domain, cur, prev: pv, hasData,
      sessions: sessionsOf.get(domain.hostname) ?? null,
      users: usersOf.get(domain.hostname) ?? null,
      unreachable: last ? !last.ok : false,
      clicksDelta: pctChange(cur.clicks, pv.clicks),
      deployed: isDeployed({ override: domain.deployedOverride, hasGscData: hasData, lastUptimeOk: last ? last.ok : null }),
    }
  })
}
