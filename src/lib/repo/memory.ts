// Repo trong bộ nhớ: chạy được khi chưa có Supabase (chỉ dùng ở dev, bị chặn ở production).
import { DISPLAY_NAMES, GROUPS } from '../catalog'
import { addDays, iso, lastDataDate } from '../dates'
import {
  generateGa4Daily, generateGscDaily, generateQueries, generateUptime,
} from '../mock/generator'
import { evaluateAlerts } from '../rules/alerts'
import type { AlertRow, Domain } from '../types'
import type { Repo } from './types'

export function createMemoryRepo(now = new Date()): Repo {
  const today = iso(now)
  const end = lastDataDate(today)
  const domains: Domain[] = GROUPS.flatMap(g =>
    g.domains.map(hostname => ({
      hostname, displayName: DISPLAY_NAMES[hostname] ?? hostname,
      groupSlug: g.slug, groupName: g.name, deployedOverride: null,
    })))
  const hosts = domains.map(d => d.hostname)

  return {
    dataEnd: () => end,
    sourceKind: async () => 'mock',
    listDomains: async () => domains,
    gscDaily: async (from, to, hostname) =>
      (hostname ? [hostname] : hosts).flatMap(h => generateGscDaily(h, from, to, end)),
    gscQueries: async (hostname, from, to) => generateQueries(hostname, from, to, end, 60),
    ga4Daily: async (from, to, hostname) =>
      (hostname ? [hostname] : hosts).flatMap(h => generateGa4Daily(h, from, to, end)),
    uptime: async hostname =>
      (hostname ? [hostname] : hosts).flatMap(h => generateUptime(h, now)),
    alerts: async () => {
      const from = addDays(end, -13)
      const gsc = hosts.flatMap(h => generateGscDaily(h, from, end, end))
      const uptime = hosts.flatMap(h => generateUptime(h, now))
      return evaluateAlerts({ hostnames: hosts, gsc, uptime, dataEnd: end }).map<AlertRow>(a => ({
        id: `${a.hostname}:${a.type}`, hostname: a.hostname, type: a.type, severity: a.severity,
        message: a.message, status: 'open', createdAt: now.toISOString(),
        periodStart: a.periodStart, periodEnd: a.periodEnd,
      }))
    },
    lastSync: async () => now.toISOString(),
  }
}
