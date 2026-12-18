// Đọc các nguồn cho trung tâm Audit. `sb` là client phiên người dùng (RLS) hoặc service role (script).
import type { SupabaseClient } from '@supabase/supabase-js'
import { parsePeriod } from '../period'
import type { Repo } from '../repo/types'
import type { PageData } from '../seo/parse'
import { findIssues } from '../seo/rules'
import { loadAudit, loadLatestScans, type ScanRow } from '../seo/store'
import { loadDomainRows } from '../views'
import { collectAudit, type AuditItem } from './issues'

export interface LoadOptions {
  hostname?: string
  /** Trang đã quét và lượt quét, nếu nơi gọi đã đọc sẵn (khỏi đọc hai lần). */
  scanned?: Promise<Awaited<ReturnType<typeof loadAudit>>>
  latest?: Promise<Map<string, ScanRow>>
}

/** `sb` null (chế độ dev chưa có Supabase): chỉ có lỗi từ số liệu, không có lỗi quét trang. */
export async function loadAuditItems(repo: Repo, sb: SupabaseClient | null, { hostname, scanned, latest }: LoadOptions = {}): Promise<AuditItem[]> {
  const end = repo.dataEnd()
  const [allRows, alerts, pagesData, scans] = await Promise.all([
    loadDomainRows(repo, parsePeriod({}, end), undefined, hostname),
    repo.alerts(),
    scanned ?? (sb ? loadAudit(sb, hostname, { text: false }) : null),
    latest ?? (sb ? loadLatestScans(sb, hostname) : null),
  ])
  const rows = hostname ? allRows.filter(r => r.domain.hostname === hostname) : allRows
  const pagesOf = new Map<string, PageData[]>()
  for (const p of pagesData?.rows ?? []) { const list = pagesOf.get(p.site); if (list) list.push(p.page); else pagesOf.set(p.site, [p.page]) }
  const byHost = new Map(rows.map(r => {
    const host = r.domain.hostname
    const pages = pagesOf.get(host) ?? []
    // Lần quét gần nhất thất bại thì trang đang lưu là của lần trước: không ghi thời điểm của lần hỏng.
    const scan = scans?.get(host)
    return [host, { issues: findIssues(pages, pagesData?.siteChecks.get(host)), scannedAt: scan?.status === 'success' ? scan.startedAt : null }]
  }))
  return collectAudit({ rows, alerts, scans: byHost, dataEnd: end })
}
