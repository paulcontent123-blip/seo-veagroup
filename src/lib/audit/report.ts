// Bộ lọc dùng chung cho trang Audit và file báo cáo, cùng các dòng của báo cáo.
import { fmtDate, fmtDateTime } from '../format'
import { countAudit, type AuditItem, type AuditKind, type Level } from './issues'

/** `fix`: các lỗi sửa được từ dashboard trên web đã cài gói (vẫn thuộc loại SEO Audit). `ai` là tên cũ của `fix`, giữ để link cũ còn mở được. */
export interface AuditFilter { kind?: AuditKind | 'fix' | 'ai' | ''; level?: Level | ''; site?: string }

export const filterAudit = (items: AuditItem[], { kind = '', level = '', site = '' }: AuditFilter) =>
  items.filter(i => (!site || i.hostname === site)
    && (!kind || (kind === 'fix' || kind === 'ai' ? i.fixMode !== null : i.kind === kind))
    && (!level || i.level === level))

const LEVEL: Record<Level, string> = { high: 'High', medium: 'Medium' }
const KIND: Record<AuditKind, string> = { data: 'Đọc dữ liệu', seo: 'SEO Audit' }
const when = (s: string | null) => (!s ? '' : s.length === 10 ? fmtDate(s) : fmtDateTime(s))

export const DETAIL_HEADER = ['Mức', 'Website', 'Tên', 'Loại', 'Lỗi', 'Nội dung', 'Cách xử lý', 'Trang bị ảnh hưởng / bằng chứng', 'Hệ thống sửa được', 'Số liệu lúc']
export const detailRows = (items: AuditItem[], names: Map<string, string>): string[][] => items.map(i => [
  LEVEL[i.level], i.hostname, names.get(i.hostname) ?? i.hostname, KIND[i.kind], i.title + (i.beforeOutage ? ' (quét trước khi web sập)' : ''),
  i.detail, i.fix ?? '', i.evidence.join('\n'), i.fixMode === 'click' ? 'Bấm Sửa' : i.fixMode === 'input' ? 'Nhập nội dung' : '', when(i.asOf),
])

export const SUMMARY_HEADER = ['Website', 'Tên', 'High', 'Medium', 'Đọc dữ liệu', 'SEO Audit', 'Tổng']
/** Mỗi web một dòng, web nhiều High đứng trước. */
export function summaryRows(items: AuditItem[], names: Map<string, string>): (string | number)[][] {
  return [...new Set(items.map(i => i.hostname))]
    .map(host => ({ host, c: countAudit(items.filter(i => i.hostname === host)) }))
    .sort((a, b) => b.c.high - a.c.high || b.c.medium - a.c.medium || a.host.localeCompare(b.host))
    .map(({ host, c }) => [host, names.get(host) ?? host, c.high, c.medium, c.data, c.seo, c.high + c.medium])
}
