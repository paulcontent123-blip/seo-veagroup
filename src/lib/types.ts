export type Severity = 'critical' | 'high' | 'medium'
export type AlertStatus = 'open' | 'acked' | 'resolved'
export type DataSourceKind = 'mock' | 'live'

export interface Domain {
  hostname: string
  displayName: string
  groupSlug: string
  groupName: string
  /** null = tự động */
  deployedOverride: boolean | null
}

export interface GscDay {
  hostname: string
  date: string // YYYY-MM-DD
  clicks: number
  impressions: number
  ctr: number
  position: number
}

export interface GscQueryRow {
  hostname: string
  date: string
  query: string
  clicks: number
  impressions: number
  ctr: number
  position: number
}

export interface Ga4Day {
  hostname: string
  date: string
  sessions: number
  totalUsers: number
  newUsers: number
  engagedSessions: number
  engagementRate: number
  avgSessionDuration: number
}

export interface UptimeCheck {
  hostname: string
  checkedAt: string // ISO
  statusCode: number | null
  ok: boolean
  responseMs: number | null
}

export interface AlertRow {
  id: string
  hostname: string
  type: string
  severity: Severity
  message: string
  status: AlertStatus
  createdAt: string
  periodStart?: string
  periodEnd?: string
}

export interface PeriodSummary {
  clicks: number
  impressions: number
  ctr: number
  /** trung bình có trọng số theo impressions */
  position: number
  days: number
}
