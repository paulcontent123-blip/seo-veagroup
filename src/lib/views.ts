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
  deployed: boolean
  /** Lần kiểm tra uptime gần nhất thất bại. */
  unreachable: boolean
}

export async function loadDomainRows(repo: Repo, period: Period): Promise<DomainRow[]> {
  const prev = previousPeriod(period.from, period.to)
  const [domains, gsc, uptime] = await Promise.all([
    repo.listDomains(),
    repo.gscDaily(prev.from, period.to),
    repo.uptime(undefined, 30),   // 30 ngày để trạng thái không mất khi lâu chưa kiểm tra
  ])
  return domains.map(domain => {
    const mine = gsc.filter(r => r.hostname === domain.hostname)
    const cur = summarize(inRange(mine, period.from, period.to))
    const pv = summarize(inRange(mine, prev.from, prev.to))
    const checks = uptime.filter(u => u.hostname === domain.hostname)
    const last = checks.length ? checks[checks.length - 1] : null
    const hasData = cur.days > 0
    return {
      domain, cur, prev: pv, hasData,
      unreachable: last ? !last.ok : false,
      clicksDelta: pctChange(cur.clicks, pv.clicks),
      deployed: isDeployed({ override: domain.deployedOverride, hasGscData: hasData, lastUptimeOk: last ? last.ok : null }),
    }
  })
}
