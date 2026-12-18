// Lỗi index nào sửa được bằng một lần bấm, và sửa thành gì. Máy chủ lấy giá trị từ đây, không nhận từ trình duyệt.
// Mọi giá trị chỉ MỞ cho Google (bỏ chặn, trỏ canonical về chính trang), không bao giờ chặn thêm.
import type { Issue, IssueCode } from './rules'

export type FixField = 'canonical' | 'robots' | 'share'
export const FIX_VALUE: Record<FixField, string> = { canonical: 'self', robots: 'index', share: 'auto' }

const FIELD_OF: Partial<Record<IssueCode, FixField>> = {
  noindex: 'robots', snippet_blocked: 'robots',
  canonical_missing: 'canonical', canonical_other_host: 'canonical', canonical_not_self: 'canonical',
  canonical_not_https: 'canonical', canonical_to_home: 'canonical', canonical_pagination: 'canonical',
  og_missing: 'share',
}

export const fixFieldOf = (code: string): FixField | null => FIELD_OF[code as IssueCode] ?? null

export const FIX_LABEL: Record<string, string> = {
  title: 'tiêu đề', description: 'mô tả', canonical: 'canonical', robots: 'cho Google lập chỉ mục', share: 'thẻ chia sẻ',
}

/** Trước và sau để người bấm xem trước khi sửa. */
export function fixPreview(issue: Pick<Issue, 'code' | 'url' | 'current'>, pageTitle: string | null): { before: string; after: string } | null {
  const field = fixFieldOf(issue.code)
  if (!field) return null
  if (field === 'canonical') return { before: issue.current ?? '(không khai báo)', after: `Trỏ về chính trang: ${issue.url}` }
  if (field === 'robots') return { before: issue.current ?? '(đang chặn)', after: 'index, follow (Google được hiện trang và đoạn trích)' }
  return { before: '(thiếu thẻ chia sẻ)', after: `og:title = "${pageTitle ?? ''}" kèm ảnh mặc định của web` }
}

/** Những web được sửa từ dashboard. Web thật chỉ thêm vào đây sau khi đã cài gói nhận sửa đổi vào web đó. DB cũng chặn bằng seo_overrides_site_check. */
export const FIXABLE_SITES: readonly string[] = ['demo', 'suaembe.com', 'xemtarot.com.vn', 'bookingkoc.com.vn']
export const isFixableSite = (site: string) => FIXABLE_SITES.includes(site)

/** Đường dẫn hợp lệ của một trang: web mẫu chỉ trong /demo-site, web thật thì ký tự thường gặp trong URL. */
export function pathAllowed(site: string, path: string): boolean {
  if (site === 'demo') return /^\/demo-site(\/[a-z0-9-]+)?$/.test(path)
  return isFixableSite(site) && /^\/[A-Za-z0-9/._~%-]{0,200}$/.test(path) && !path.includes('..')
}
