// Bổ sung nhận xét tự động bằng kết quả SEO Audit (trang thật đã quét). Không dùng AI, không bịa số.
import type { Insight, InsightItem } from '../rules/insight'
import type { PageData } from './parse'
import { countBySeverity, findIssues, HOW_TO, ISSUE_LABEL, SITE_CODES, type IssueCode, type IssueSeverity } from './rules'
import type { SiteChecks } from './site-checks'

const ADVICE: Partial<Record<IssueCode, string>> = {
  title_duplicate: 'Đặt tiêu đề riêng, mô tả đúng nội dung của từng trang.',
  title_missing: 'Bổ sung thẻ tiêu đề cho các trang này.',
  title_length: 'Viết lại tiêu đề trong khoảng 15–65 ký tự.',
  desc_duplicate: 'Viết mô tả riêng cho từng trang.',
  desc_missing: 'Bổ sung meta description cho các trang này.',
  desc_length: 'Chỉnh mô tả trong khoảng 50–160 ký tự.',
}
const KIND: Record<IssueSeverity, InsightItem['kind']> = { high: 'warning', medium: 'tip', low: 'info' }
const RANK: Record<IssueSeverity, number> = { high: 0, medium: 1, low: 2 }
const MAX_AUDIT = 4
const MAX_ITEMS = 7

/** Gom lỗi theo loại, nặng và phổ biến trước. */
export function auditItems(pages: PageData[], site?: SiteChecks | null): InsightItem[] {
  const groups = new Map<IssueCode, { severity: IssueSeverity; urls: Set<string> }>()
  for (const i of findIssues(pages, site)) {
    const g = groups.get(i.code) ?? { severity: i.severity, urls: new Set<string>() }
    g.urls.add(i.url)
    groups.set(i.code, g)
  }
  return [...groups]
    .sort(([, a], [, b]) => RANK[a.severity] - RANK[b.severity] || b.urls.size - a.urls.size)
    .slice(0, MAX_AUDIT)
    .map(([code, g]) => ({
      kind: KIND[g.severity],
      text: `${ISSUE_LABEL[code]}${SITE_CODES.has(code) ? '.' : `: ${g.urls.size}/${pages.length} trang đã quét.`} ${ADVICE[code] ?? HOW_TO[code] ?? ''}`.trim(),
    }))
}

export interface AuditContext {
  hasData: boolean
  pages: PageData[]
  site?: SiteChecks | null
  /** Email service account (chỉ truyền cho Admin) để hướng dẫn cấp quyền. */
  serviceEmail: string | null
}

export function enrichInsight(base: Insight, ctx: AuditContext): Insight {
  const summary = [...base.summary]
  if (ctx.pages.length) {
    const c = countBySeverity(findIssues(ctx.pages, ctx.site))
    summary.push(`SEO Audit đã quét ${ctx.pages.length} trang (tính theo từng trang: ${c.high} lỗi High, ${c.medium + c.low} Medium).`)
  }

  const audit: InsightItem[] = ctx.pages.length ? auditItems(ctx.pages, ctx.site)
    : [{ kind: 'info', text: 'Chưa có kết quả quét trang. Bấm "Quét SEO domain này" để xem lỗi on-page.' }]
  // Khi chưa có số GSC, các gợi ý chung theo ngành không giúp gì: thay bằng việc cần làm cụ thể.
  const access: InsightItem[] = ctx.hasData ? [] : [{
    kind: 'info',
    text: ctx.serviceEmail
      ? `Chưa có số Search Console trong kỳ này. Nếu web chưa cấp quyền: thêm ${ctx.serviceEmail} vào property (Cài đặt → Người dùng và quyền, quyền "Bị hạn chế") rồi bấm Sync.`
      : 'Chưa có số Search Console trong kỳ này. Nhờ quản trị viên kiểm tra quyền truy cập property.',
  }]
  const own = ctx.hasData ? base.items : []
  const warnings = own.filter(i => i.kind === 'warning')
  const rest = own.filter(i => i.kind !== 'warning')
  return { summary, items: [...warnings, ...audit, ...access, ...rest].slice(0, MAX_ITEMS) }
}
