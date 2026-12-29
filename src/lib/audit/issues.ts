// Gom lỗi từ mọi nguồn về một danh sách: 2 loại có dữ liệu, 2 mức, mỗi web mỗi "chuyện" chỉ một dòng (spec 010).
// Hàm thuần: trang Audit, chi tiết domain, bảng Domains và báo cáo cùng gọi nên số luôn khớp.
import { buildSeoActions, type SeoAction, type SeoActionKey } from '../rules/seo-actions'
import { fixModeOf, type FixMode } from '../seo/fixes'
import { HOW_TO, ISSUE_LABEL, SITE_CODES, type Issue, type IssueCode } from '../seo/rules'
import type { AlertRow, Severity } from '../types'
import { connectionOf, type DomainRow } from '../views'

/** `data`: đọc số liệu; `seo`: quét trang. Loại thứ ba (hệ thống tự sửa) là cờ `fixMode` trên lỗi quét trang. */
export type AuditKind = 'data' | 'seo'
export type Level = 'high' | 'medium'

export interface AuditItem {
  hostname: string
  kind: AuditKind
  level: Level
  /** "Chuyện" dùng để khử trùng; duy nhất trong một domain. */
  topic: string
  title: string
  detail: string
  fix: string | null
  /** Lỗi bị gộp vào dòng này và các trang bị ảnh hưởng. */
  evidence: string[]
  /** Số trang bị lỗi quét, đếm đủ (`evidence` bị cắt bớt). null: lỗi chung của cả web, hoặc không phải lỗi quét. */
  pages: number | null
  /** Thời điểm của số liệu làm căn cứ (lần quét, ngày phát hiện, ngày cuối có dữ liệu). */
  asOf: string | null
  /** Sửa được từ dashboard trên web đã cài gói: 'click' bấm Sửa, 'input' nhập nội dung rồi Áp dụng, null = không (thay đổi 016). */
  fixMode: FixMode | null
  /** Sinh từ một cảnh báo đang mở (trang Alerts chỉ liệt kê những dòng này). */
  fromAlert: boolean
  /** Lỗi quét trang của web đang sập: số liệu từ trước khi sập. */
  beforeOutage: boolean
}

export const toLevel = (s: Severity | 'low'): Level => (s === 'critical' || s === 'high' ? 'high' : 'medium')
const worst = (levels: Level[]): Level => (levels.includes('high') ? 'high' : 'medium')

const ALERT_TOPIC: Record<string, { topic: string; title: string; fix: string }> = {
  site_down: { topic: 'outage', title: 'Web không truy cập được', fix: 'Kiểm tra máy chủ, tên miền và chứng chỉ; liên hệ hosting.' },
  slow_response: { topic: 'speed', title: 'Máy chủ phản hồi chậm', fix: 'Xem cache, CDN và cấu hình máy chủ.' },
  click_drop: { topic: 'clicks', title: 'Clicks giảm', fix: 'Xem từ khóa và trang mất clicks trong kỳ.' },
  position_drop: { topic: 'rank', title: 'Tụt vị trí trung bình', fix: 'Xem từ khóa tụt hạng và nội dung trang tương ứng.' },
}
const ACTION_TOPIC: Record<SeoActionKey, { topic: string; title: string }> = {
  low_ctr_high_impr: { topic: 'ctr', title: 'CTR thấp' },
  low_ctr: { topic: 'ctr', title: 'CTR thấp' },
  low_clicks: { topic: 'ctr', title: 'CTR thấp' },
  page_two: { topic: 'rank', title: 'Thứ hạng cần cải thiện' },
  deep_position: { topic: 'rank', title: 'Thứ hạng cần cải thiện' },
}
/** Lỗi quét trang cũng có nghĩa là "web không vào được"; riêng lỗi tải trang chỉ tính trang chủ. */
const OUTAGE_PAGE: ReadonlySet<IssueCode> = new Set<IssueCode>(['server_error', 'http_error'])
const OUTAGE_SITE: ReadonlySet<IssueCode> = new Set<IssueCode>(['robots_error', 'ssl_invalid'])
const MAX_PATHS = 10

export interface AuditInput {
  /** Số liệu 28 ngày của các domain đang hoạt động. */
  rows: DomainRow[]
  /** Cảnh báo còn hiệu lực. */
  alerts: AlertRow[]
  /** Lỗi quét trang (findIssues) theo domain, và thời điểm quét. */
  scans: Map<string, { issues: Issue[]; scannedAt: string | null }>
  dataEnd: string
}

export function collectAudit({ rows, alerts, scans, dataEnd }: AuditInput): AuditItem[] {
  return rows.flatMap(r => forDomain(r, alerts.filter(a => a.hostname === r.domain.hostname), scans.get(r.domain.hostname), dataEnd))
    .sort((a, b) => Number(b.level === 'high') - Number(a.level === 'high') || a.hostname.localeCompare(b.hostname) || a.kind.localeCompare(b.kind) || a.title.localeCompare(b.title, 'vi'))
}

function forDomain(row: DomainRow, alerts: AlertRow[], scan: { issues: Issue[]; scannedAt: string | null } | undefined, dataEnd: string): AuditItem[] {
  const hostname = row.domain.hostname
  const items = new Map<string, AuditItem>()
  const base = { hostname, evidence: [] as string[], pages: null as number | null, fixMode: null as FixMode | null, beforeOutage: false, fromAlert: false }

  for (const a of alerts) {
    const t = ALERT_TOPIC[a.type] ?? { topic: a.type, title: a.type, fix: '' }
    const old = items.get(t.topic)
    if (old) { old.evidence.push(a.message); old.level = worst([old.level, toLevel(a.severity)]); continue }
    items.set(t.topic, { ...base, evidence: [], fromAlert: true, kind: 'data', level: toLevel(a.severity), topic: t.topic, title: t.title, detail: a.message, fix: t.fix || null, asOf: a.createdAt })
  }

  // Gợi ý từ số liệu: nhập các gợi ý cùng chuyện; chuyện đã có cảnh báo thì gợi ý chỉ là bằng chứng.
  const actions: SeoAction[] = row.hasData ? buildSeoActions(hostname, row.cur) : []
  for (const a of [...actions].sort((x, y) => Number(y.priority === 'high') - Number(x.priority === 'high'))) {
    const t = ACTION_TOPIC[a.key]
    const old = items.get(t.topic)
    if (old) { old.evidence.push(a.task); old.level = worst([old.level, a.priority]); continue }
    items.set(t.topic, { ...base, evidence: [], kind: 'data', level: a.priority, topic: t.topic, title: t.title, detail: a.task, fix: null, asOf: dataEnd })
  }

  // Web đang chạy mà chỉ có một trong hai nguồn số liệu. Không có cả hai thường là web chưa triển khai.
  const connection = connectionOf(row)
  if (connection === 'gsc' || connection === 'ga4') {
    const missing = connection === 'gsc' ? 'GA4' : 'Search Console'
    const topic = connection === 'gsc' ? 'ga4' : 'gsc'
    items.set(topic, {
      ...base, evidence: [], kind: 'data', level: 'medium', topic, title: `Thiếu số ${missing}`,
      detail: `Web có số ${connection === 'gsc' ? 'Search Console' : 'GA4'} nhưng không có số ${missing} trong 28 ngày.`,
      fix: 'Vào Settings, bấm "Kiểm tra kết nối" để xem lý do.', asOf: dataEnd,
    })
  }

  // Web chưa từng vào được thì không có cảnh báo sập (luật chỉ báo web đang chạy rồi hỏng): vẫn ghi để khỏi sót.
  if (row.unreachable && !items.has('outage')) {
    items.set('outage', {
      ...base, evidence: [], kind: 'data', level: 'medium', topic: 'outage', title: 'Web không truy cập được',
      detail: 'Lần đo gần nhất không vào được web. Có thể web chưa triển khai hoặc đang hỏng.', fix: ALERT_TOPIC.site_down.fix, asOf: null,
    })
  }

  const down = items.get('outage')
  const byCode = new Map<IssueCode, Issue[]>()
  for (const i of scan?.issues ?? []) {
    const merged = down && (OUTAGE_SITE.has(i.code) || (OUTAGE_PAGE.has(i.code) && i.path === '/'))
    if (merged) down.evidence.push(`${ISSUE_LABEL[i.code]}: ${i.message}`)
    else if (i.code === 'analytics_missing' && items.has('ga4')) items.get('ga4')!.evidence.push(`${ISSUE_LABEL[i.code]}: ${i.path}`)
    else byCode.set(i.code, [...(byCode.get(i.code) ?? []), i])
  }
  for (const [code, list] of byCode) {
    const paths = [...new Set(list.map(i => i.path))]
    items.set(`scan:${code}`, {
      ...base, kind: 'seo', level: worst(list.map(i => toLevel(i.severity))), topic: `scan:${code}`, title: ISSUE_LABEL[code],
      detail: paths.length > 1 ? `${paths.length} trang. Ví dụ: ${list[0].message}` : list[0].message,
      fix: HOW_TO[code] ?? null,
      evidence: paths.length > MAX_PATHS ? [...paths.slice(0, MAX_PATHS), `và ${paths.length - MAX_PATHS} trang khác`] : paths,
      pages: SITE_CODES.has(code) ? null : paths.length,
      asOf: scan!.scannedAt, fixMode: fixModeOf(hostname, code), beforeOutage: !!down,
    })
  }
  return [...items.values()]
}

export function countAudit(items: AuditItem[]) {
  const n = (f: (i: AuditItem) => boolean) => items.filter(f).length
  return { high: n(i => i.level === 'high'), medium: n(i => i.level === 'medium'), data: n(i => i.kind === 'data'), seo: n(i => i.kind === 'seo'), fixable: n(i => i.fixMode !== null) }
}
