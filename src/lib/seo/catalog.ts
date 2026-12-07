// Mô tả bộ luật quét trang để hiển thị. Mức độ phải khớp với findIssues (có test canh).
import { DESC_MAX, DESC_MIN, TITLE_MAX, TITLE_MIN, type IssueCode, type IssueSeverity } from './rules'

export interface RuleInfo {
  code: IssueCode
  severity: IssueSeverity
  condition: string
  /** true: phù hợp hướng dẫn công khai của Google; false: thông lệ trong nghề SEO. */
  google: boolean
}

export const RULE_CATALOG: RuleInfo[] = [
  { code: 'http_error', severity: 'high', google: true, condition: 'Trang trong sitemap trả mã 400 trở lên hoặc không tải được' },
  { code: 'noindex', severity: 'high', google: true, condition: 'Trang có noindex (thẻ meta hoặc header)' },
  { code: 'title_missing', severity: 'high', google: true, condition: 'Không có thẻ <title>' },
  { code: 'title_duplicate', severity: 'high', google: true, condition: 'Tiêu đề giống trang khác (không phân biệt hoa thường)' },
  { code: 'canonical_other_host', severity: 'high', google: true, condition: 'Canonical trỏ sang tên miền khác' },
  { code: 'title_length', severity: 'medium', google: false, condition: `Tiêu đề ngắn hơn ${TITLE_MIN} hoặc dài hơn ${TITLE_MAX} ký tự` },
  { code: 'desc_missing', severity: 'medium', google: true, condition: 'Không có meta description' },
  { code: 'desc_duplicate', severity: 'medium', google: true, condition: 'Mô tả giống trang khác' },
  { code: 'desc_length', severity: 'medium', google: false, condition: `Mô tả ngắn hơn ${DESC_MIN} hoặc dài hơn ${DESC_MAX} ký tự` },
  { code: 'h1_missing', severity: 'medium', google: false, condition: 'Không có thẻ H1' },
  { code: 'canonical_missing', severity: 'medium', google: true, condition: 'Không khai báo canonical' },
  { code: 'h1_multiple', severity: 'low', google: false, condition: 'Có từ hai thẻ H1 trở lên (Google cho biết điều này không phải vấn đề lớn)' },
  { code: 'og_missing', severity: 'low', google: false, condition: 'Thiếu og:title hoặc og:image' },
  { code: 'jsonld_missing', severity: 'low', google: true, condition: 'Không có dữ liệu cấu trúc JSON-LD (khuyến khích, không bắt buộc)' },
  { code: 'img_alt', severity: 'low', google: true, condition: 'Ảnh không có thuộc tính alt' },
]
