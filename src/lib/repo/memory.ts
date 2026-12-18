// Repo trong bộ nhớ: chạy được khi chưa có Supabase (chỉ dùng ở dev, bị chặn ở production).
import { DISPLAY_NAMES, GROUPS } from '../catalog'
import { addDays, iso, lastDataDate } from '../dates'
import { hourlyBars, rankRows } from '../keywords/view'
import {
  generateGa4Daily, generateGscDaily, generateQueries, generateUptime,
} from '../mock/generator'
import { evaluateAlerts } from '../rules/alerts'
import type { AlertRow, AlertStatus, Domain } from '../types'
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
    keywordRanks: async (to, hostname) => new Map((hostname ? [hostname] : hosts).map(h =>
      [h, rankRows(generateQueries(h, addDays(to, -13), to, end, 60), to)] as const)),
    uptime: async (hostname, days = 3) =>
      (hostname ? [hostname] : hosts).flatMap(h => generateUptime(h, now, days)),
    uptimeBars: async () => new Map(hosts.map(h => [h, hourlyBars(generateUptime(h, now, 1), now.getTime())])),
    lastChecks: async (days, okOnly) => new Map(hosts.flatMap(h => {
      const last = generateUptime(h, now, days).filter(c => !okOnly || c.ok).at(-1)
      return last ? [[h, last] as const] : []
    })),
    recentUptime: async (hostname, limit) => generateUptime(hostname, now, 30).slice(-limit),
    tasksSupported: false,
    tasks: async () => [],
    openTaskCount: async () => 0,
    members: async () => [],
    alertById: async id => (await memoryAlerts()).find(a => a.id === id) ?? null,
    alerts: async (statuses: AlertStatus[] = ['open', 'acked']) => {
      if (!statuses.includes('open')) return []
      return memoryAlerts()
    },
    lastSync: async () => now.toISOString(),
  }

  async function memoryAlerts(): Promise<AlertRow[]> {
    const from = addDays(end, -13)
    const gsc = hosts.flatMap(h => generateGscDaily(h, from, end, end))
    const uptime = hosts.flatMap(h => generateUptime(h, now))
    return evaluateAlerts({ hostnames: hosts, gsc, uptime, dataEnd: end }).map<AlertRow>(a => ({
      id: `${a.hostname}:${a.type}`, hostname: a.hostname, type: a.type, severity: a.severity,
      message: a.message, status: 'open', createdAt: now.toISOString(),
      periodStart: a.periodStart, periodEnd: a.periodEnd,
    }))
  }
}
