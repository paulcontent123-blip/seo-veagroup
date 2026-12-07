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
  ackedAt?: string
  resolvedAt?: string
  /** true: Admin đóng tay; false: hệ thống tự đóng khi số liệu hồi phục. Chỉ có ý nghĩa khi status = resolved. */
  resolvedByPerson?: boolean
}

export type TaskSource = 'alert' | 'seo_action' | 'manual'
export type TaskStatusValue = 'open' | 'in_progress' | 'done' | 'cancelled'

export interface TaskRow {
  id: string
  hostname: string
  displayName: string
  source: TaskSource
  alertId: string | null
  actionKey: string | null
  title: string
  description: string
  assigneeId: string | null
  assigneeEmail: string | null
  dueDate: string | null
  status: TaskStatusValue
  resultNote: string | null
  doneOn: string | null
  createdAt: string
}

export interface TaskFilter { hostname?: string; assigneeId?: string; statuses?: TaskStatusValue[] }
export interface MemberRef { id: string; email: string }

export interface PeriodSummary {
  clicks: number
  impressions: number
  ctr: number
  /** trung bình có trọng số theo impressions */
  position: number
  days: number
}
