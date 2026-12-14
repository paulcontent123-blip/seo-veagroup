// Đọc các nguồn cho trung tâm Audit. `sb` là client phiên người dùng (RLS) hoặc service role (script).
import type { SupabaseClient } from '@supabase/supabase-js'
import { parsePeriod } from '../period'
import type { Repo } from '../repo/types'
import { findIssues } from '../seo/rules'
import { loadAudit, loadLatestScans } from '../seo/store'
import { loadDomainRows } from '../views'
import { collectAudit, type AuditItem } from './issues'

export async function loadAuditItems(repo: Repo, sb: SupabaseClient, hostname?: string): Promise<AuditItem[]> {
  const end = repo.dataEnd()
  const [allRows, alerts, scanned, latest] = await Promise.all([
    loadDomainRows(repo, parsePeriod({}, end)),
    repo.alerts(),
    loadAudit(sb, hostname, { text: false }),
    loadLatestScans(sb, hostname),
  ])
  const rows = hostname ? allRows.filter(r => r.domain.hostname === hostname) : allRows
  const scans = new Map(rows.map(r => {
    const host = r.domain.hostname
    const pages = scanned.rows.filter(p => p.site === host).map(p => p.page)
    // Lần quét gần nhất thất bại thì trang đang lưu là của lần trước: không ghi thời điểm của lần hỏng.
    const scan = latest.get(host)
    return [host, { issues: findIssues(pages, scanned.siteChecks.get(host)), scannedAt: scan?.status === 'success' ? scan.startedAt : null }]
  }))
  return collectAudit({ rows, alerts, scans, dataEnd: end })
}
