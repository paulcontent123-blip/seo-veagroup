import type { PageData } from './parse'

/** Ngưỡng theo quy ước phổ biến để tiêu đề/mô tả không bị cắt trên kết quả tìm kiếm; không phải quy định của Google. */
export const TITLE_MIN = 15
export const TITLE_MAX = 65
export const DESC_MIN = 50
export const DESC_MAX = 160

export type IssueSeverity = 'high' | 'medium' | 'low'
export type IssueCode =
  | 'http_error' | 'noindex' | 'title_missing' | 'title_length' | 'title_duplicate' | 'desc_missing' | 'desc_length'
  | 'desc_duplicate' | 'h1_missing' | 'h1_multiple' | 'canonical_missing' | 'canonical_other_host'
  | 'og_missing' | 'jsonld_missing' | 'img_alt'

export interface Issue {
  code: IssueCode
  severity: IssueSeverity
  url: string
  path: string
  message: string
  current: string | null
  /** Có nếu lỗi sửa được bằng cách đổi tiêu đề hoặc mô tả. */
  field?: 'title' | 'description'
}

export const ISSUE_LABEL: Record<IssueCode, string> = {
  http_error: 'Trang lỗi', noindex: 'Bị noindex', title_missing: 'Thiếu tiêu đề', title_length: 'Độ dài tiêu đề',
  title_duplicate: 'Trùng tiêu đề', desc_missing: 'Thiếu mô tả', desc_length: 'Độ dài mô tả', desc_duplicate: 'Trùng mô tả',
  h1_missing: 'Thiếu H1', h1_multiple: 'Nhiều H1', canonical_missing: 'Thiếu canonical',
  canonical_other_host: 'Canonical sang domain khác', og_missing: 'Thiếu thẻ chia sẻ', jsonld_missing: 'Thiếu dữ liệu cấu trúc',
  img_alt: 'Ảnh thiếu alt',
}

export const HOW_TO: Partial<Record<IssueCode, string>> = {
  http_error: 'Sửa trang hoặc bỏ URL khỏi sitemap; nếu trang đã chuyển, đặt chuyển hướng 301.',
  noindex: 'Gỡ thẻ noindex nếu muốn trang xuất hiện trên Google, hoặc bỏ URL khỏi sitemap.',
  h1_missing: 'Thêm một tiêu đề H1 nói đúng nội dung chính của trang.',
  h1_multiple: 'Giữ một H1, các đề mục khác dùng H2/H3.',
  canonical_missing: 'Thêm thẻ canonical trỏ tới địa chỉ chính thức của trang.',
  canonical_other_host: 'Kiểm tra canonical: trỏ sang domain khác sẽ khiến Google bỏ qua trang này.',
  og_missing: 'Thêm og:title và og:image để chia sẻ trên mạng xã hội hiển thị đẹp.',
  jsonld_missing: 'Thêm dữ liệu cấu trúc phù hợp (Organization, Article, FAQPage…).',
  img_alt: 'Thêm thuộc tính alt mô tả ảnh (ảnh trang trí dùng alt="").',
}

const RANK: Record<IssueSeverity, number> = { high: 0, medium: 1, low: 2 }
const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, '') } catch { return null } }
const key = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim()

export function findIssues(pages: PageData[]): Issue[] {
  const out: Issue[] = []
  const count = (f: (p: PageData) => string | null) => {
    const m = new Map<string, number>()
    for (const p of pages) { const v = f(p); if (v) m.set(key(v), (m.get(key(v)) ?? 0) + 1) }
    return m
  }
  const titles = count(p => p.title)
  const descs = count(p => p.description)

  for (const p of pages) {
    const add = (code: IssueCode, severity: IssueSeverity, message: string, current: string | null = null, field?: Issue['field']) =>
      out.push({ code, severity, url: p.url, path: p.path, message, current, field })

    if (p.error || p.status === null || p.status >= 400) {
      add('http_error', 'high', p.status && p.status >= 400 ? `Trang trả mã ${p.status}` : `Không đọc được trang: ${p.error}`, p.error ?? String(p.status))
      continue
    }
    if (p.robots && /\bnoindex\b|\bnone\b/i.test(p.robots)) add('noindex', 'high', 'Trang yêu cầu Google không lập chỉ mục', p.robots)

    if (!p.title) add('title_missing', 'high', 'Trang không có tiêu đề', null, 'title')
    else {
      if (p.title.length < TITLE_MIN || p.title.length > TITLE_MAX) {
        add('title_length', 'medium', `Tiêu đề ${p.title.length} ký tự (nên ${TITLE_MIN}–${TITLE_MAX})`, p.title, 'title')
      }
      const n = titles.get(key(p.title))!
      if (n > 1) add('title_duplicate', 'high', `Tiêu đề trùng với ${n - 1} trang khác`, p.title, 'title')
    }

    if (!p.description) add('desc_missing', 'medium', 'Trang không có meta description', null, 'description')
    else {
      if (p.description.length < DESC_MIN || p.description.length > DESC_MAX) {
        add('desc_length', 'medium', `Mô tả ${p.description.length} ký tự (nên ${DESC_MIN}–${DESC_MAX})`, p.description, 'description')
      }
      const n = descs.get(key(p.description))!
      if (n > 1) add('desc_duplicate', 'medium', `Mô tả trùng với ${n - 1} trang khác`, p.description, 'description')
    }

    if (p.h1.length === 0) add('h1_missing', 'medium', 'Trang không có thẻ H1')
    else if (p.h1.length > 1) add('h1_multiple', 'low', `Trang có ${p.h1.length} thẻ H1`, p.h1.join(' | '))

    if (!p.canonical) add('canonical_missing', 'medium', 'Không khai báo canonical')
    else if (hostOf(p.canonical) !== hostOf(p.url)) add('canonical_other_host', 'high', 'Canonical trỏ sang domain khác', p.canonical)

    if (!p.ogTitle || !p.hasOgImage) add('og_missing', 'low', `Thiếu ${[!p.ogTitle && 'og:title', !p.hasOgImage && 'og:image'].filter(Boolean).join(' và ')}`)
    if (p.jsonld.length === 0) add('jsonld_missing', 'low', 'Không có dữ liệu cấu trúc JSON-LD')
    if (p.imagesNoAlt > 0) add('img_alt', 'low', `${p.imagesNoAlt}/${p.images} ảnh thiếu alt`)
  }
  return out.sort((a, b) => RANK[a.severity] - RANK[b.severity] || a.path.localeCompare(b.path))
}

export const countBySeverity = (issues: Issue[]) => ({
  high: issues.filter(i => i.severity === 'high').length,
  medium: issues.filter(i => i.severity === 'medium').length,
  low: issues.filter(i => i.severity === 'low').length,
})
