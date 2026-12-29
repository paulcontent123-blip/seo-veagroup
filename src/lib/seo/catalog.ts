// Mô tả bộ luật quét trang để hiển thị. Mức độ phải khớp với findIssues (có test canh).
import { CANNIBAL_MIN_IMPRESSIONS, CANNIBAL_SECOND_SHARE, NOT_INDEXED_MIN_AGE_DAYS } from './google-facts'
import { ARTICLE_MIN_H2, ARTICLE_MIN_IMAGES, ARTICLE_MIN_WORDS, CONTENT_MIN_WORDS, H1_MAX, URL_PATH_MAX, DESC_MAX, DESC_MIN, BOT_ONLY_HOSTS_MIN, HOME_CANONICAL_MIN, SSL_HIGH_DAYS, SSL_WARN_DAYS, TITLE_MAX, TITLE_MIN, type IssueCode, type IssueSeverity } from './rules'
import { CLS_BAD, CLS_OK, IMAGE_HEAVY_BYTES, LCP_OK_MS, LCP_SLOW_MS } from './speed-facts'

export interface RuleInfo {
  code: IssueCode
  severity: IssueSeverity
  condition: string
  /** true: phù hợp hướng dẫn công khai của Google; false: thông lệ trong nghề SEO. */
  google: boolean
  /** Mã trong checklist SEO mà luật này liên quan (thường chỉ kiểm một phần). */
  criteria: string[]
}

const BASE: Omit<RuleInfo, 'criteria'>[] = [
  { code: 'http_error', severity: 'high', google: true, condition: 'Trang trong sitemap trả mã 400–499 hoặc không tải được' },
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
  { code: 'jsonld_missing', severity: 'low', google: true, condition: 'Không có dữ liệu cấu trúc JSON-LD (khuyến khích, không bắt buộc; không kiểm từng trường)' },
  { code: 'img_alt', severity: 'low', google: true, condition: 'Ảnh không có thuộc tính alt' },
  { code: 'robots_blocks', severity: 'high', google: true, condition: 'robots.txt không cho Googlebot đọc trang chủ hoặc URL trong sitemap' },
  { code: 'robots_error', severity: 'high', google: true, condition: '/robots.txt trả 5xx hoặc không tải được' },
  { code: 'bingbot_blocked', severity: 'high', google: false, condition: 'robots.txt không cho Bingbot đọc trang chủ hoặc URL trong sitemap' },
  { code: 'canonical_target_bad', severity: 'high', google: true, condition: 'Trang đích của canonical lỗi, bị chuyển hướng hoặc noindex (kiểm tối đa 10 đích)' },
  { code: 'ssl_invalid', severity: 'high', google: false, condition: `Chứng chỉ (www và không www) không hợp lệ hoặc còn từ ${SSL_HIGH_DAYS} ngày trở xuống` },
  { code: 'ssl_expiring', severity: 'medium', google: false, condition: `Chứng chỉ còn từ ${SSL_WARN_DAYS} ngày trở xuống` },
  { code: 'robots_invalid', severity: 'medium', google: false, condition: '/robots.txt không trả 200, trả HTML hoặc lớn hơn 500 KiB' },
  { code: 'http_redirect', severity: 'medium', google: true, condition: 'http không chuyển một bước 301/308 tới địa chỉ https chính' },
  { code: 'sitemap_redirect', severity: 'medium', google: true, condition: 'URL trong sitemap bị chuyển hướng' },
  { code: 'canonical_not_self', severity: 'medium', google: false, condition: 'Canonical cùng website nhưng không trỏ về chính trang' },
  { code: 'canonical_not_https', severity: 'medium', google: true, condition: 'Canonical viết tương đối hoặc dùng http://' },
  { code: 'canonical_multiple', severity: 'medium', google: true, condition: 'Có hơn một thẻ canonical (không kiểm vị trí trong <head>)' },
  { code: 'robots_meta_multiple', severity: 'medium', google: false, condition: 'Có hơn một thẻ meta robots' },
  { code: 'snippet_blocked', severity: 'medium', google: true, condition: 'Trang có nosnippet hoặc max-snippet:0' },
  { code: 'viewport_missing', severity: 'medium', google: true, condition: 'Không có viewport width=device-width' },
  { code: 'mixed_content', severity: 'medium', google: true, condition: 'Trang https tải ảnh, script, CSS hoặc iframe qua http' },
  { code: 'robots_no_sitemap', severity: 'low', google: true, condition: 'robots.txt không khai báo Sitemap:, khai báo không đầy đủ hoặc sitemap không mở được' },
  { code: 'lang_missing', severity: 'low', google: false, condition: 'Thẻ <html> không có lang (không kiểm đúng ngôn ngữ)' },
  { code: 'url_format', severity: 'low', google: true, condition: 'Đường dẫn có gạch dưới, chữ hoa, dấu tiếng Việt, hai gạch ngang liền nhau hoặc gạch ngang ở cuối' },
  { code: 'content_duplicate', severity: 'high', google: true, condition: `Phần chữ trong HTML trùng hoàn toàn với trang khác của cùng web (từ ${CONTENT_MIN_WORDS} từ)` },
  { code: 'content_empty', severity: 'medium', google: false, condition: `Dưới ${CONTENT_MIN_WORDS} từ trong HTML máy chủ trả về (trừ trang noindex)` },
  { code: 'h1_length', severity: 'low', google: false, condition: `H1 dài hơn ${H1_MAX} ký tự` },
  { code: 'url_long', severity: 'low', google: true, condition: `Phần sau tên miền (đã giải mã, không tính tham số) dài hơn ${URL_PATH_MAX} ký tự; con số này lấy từ tài liệu kế hoạch` },
  { code: 'image_name', severity: 'low', google: true, condition: 'Ảnh trong nội dung có tên kiểu IMG_1234, chỉ có số hoặc chuỗi mã' },
  { code: 'article_short', severity: 'low', google: false, condition: `Bài viết dưới ${ARTICLE_MIN_WORDS} từ` },
  { code: 'article_headings', severity: 'low', google: false, condition: `Bài viết dưới ${ARTICLE_MIN_H2} thẻ H2` },
  { code: 'article_images', severity: 'low', google: false, condition: `Bài viết dưới ${ARTICLE_MIN_IMAGES} ảnh trong nội dung` },
  { code: 'breadcrumb_missing', severity: 'low', google: true, condition: 'Bài viết không có breadcrumb trong HTML lẫn JSON-LD' },
  { code: 'home_schema', severity: 'low', google: false, condition: 'Trang chủ thiếu JSON-LD Organization hoặc WebSite' },
  { code: 'canonical_to_home', severity: 'high', google: true, condition: `Từ ${HOME_CANONICAL_MIN} trang con trở lên cùng canonical về trang chủ` },
  { code: 'canonical_pagination', severity: 'medium', google: true, condition: 'Trang 2 trở đi (?page=, /page/) canonical về trang khác số' },
  { code: 'analytics_missing', severity: 'medium', google: false, condition: 'HTML không có mã GA4 hay Tag Manager (không kiểm được GA4 cài bên trong Tag Manager)' },
  { code: 'soft_404', severity: 'medium', google: true, condition: 'Địa chỉ không tồn tại vẫn trả 200' },
  { code: 'host_duplicate', severity: 'medium', google: true, condition: 'Bản www và không www cùng trả 200' },
  { code: 'sitemap_wrong_host', severity: 'high', google: true, condition: 'Dòng Sitemap: hoặc địa chỉ trong sitemap thuộc tên miền khác (kể cả localhost)' },
  { code: 'server_error', severity: 'high', google: true, condition: 'Trang trả mã 500 trở lên (tại thời điểm quét)' },
  { code: 'no_internal_links', severity: 'medium', google: true, condition: 'HTML không có thẻ <a href> nội bộ nào' },
  { code: 'bot_redirect', severity: 'high', google: true, condition: 'Trang chủ: khách vào từ Google và Googlebot đến hai địa chỉ khác nhau (không bắt được chuyển hướng bằng JavaScript)' },
  { code: 'bot_content', severity: 'high', google: true, condition: `Trang chủ: tiêu đề khác nhau, hoặc từ ${BOT_ONLY_HOSTS_MIN} tên miền ngoài chỉ Googlebot thấy` },
  { code: 'not_indexed', severity: 'high', google: true, condition: `Trang trong sitemap, không noindex, mà Google báo chưa index (High ở trang chủ, Medium ở trang khác; bỏ qua địa chỉ mới vào sitemap dưới ${NOT_INDEXED_MIN_AGE_DAYS} ngày)` },
  { code: 'google_canonical_diff', severity: 'medium', google: true, condition: 'Google chọn canonical khác với canonical web khai báo' },
  { code: 'keyword_cannibal', severity: 'medium', google: false, condition: `Từ khóa từ ${CANNIBAL_MIN_IMPRESSIONS} lượt hiển thị trong 28 ngày và trang đứng thứ hai chiếm từ ${CANNIBAL_SECOND_SHARE * 100}%` },
  { code: 'speed_lcp', severity: 'high', google: true, condition: `Số đo thử trên di động: nội dung chính (LCP) hiện sau ${LCP_SLOW_MS / 1000} giây là High, trên ${String(LCP_OK_MS / 1000).replace('.', ',')} giây là Medium; hai lần đo cách nhau ít nhất 12 giờ cùng vượt` },
  { code: 'speed_cls', severity: 'high', google: true, condition: `Số đo thử trên di động: độ nhảy bố cục (CLS) trên ${String(CLS_BAD).replace('.', ',')} là High, trên ${String(CLS_OK).replace('.', ',')} là Medium; hai lần đo cách nhau ít nhất 12 giờ cùng vượt` },
  { code: 'image_heavy', severity: 'low', google: false, condition: `Có ảnh trên ${IMAGE_HEAVY_BYTES / 1024} KB tải lúc mở trang trên di động (lần đo thành công gần nhất)` },
]

const CRITERIA: Partial<Record<IssueCode, string[]>> = {
  http_error: ['CI-024', 'CI-017'], noindex: ['CI-007', 'CI-008', 'CI-009', 'CI-017'], title_missing: ['ND-001'], title_duplicate: ['ND-001'],
  title_length: ['ND-004'], desc_missing: ['ND-007'], desc_duplicate: ['ND-007'], h1_missing: ['ND-010'], h1_multiple: ['ND-010'],
  canonical_missing: ['CI-012'], canonical_other_host: ['CI-012', 'CI-014'], img_alt: ['ND-020'], jsonld_missing: ['ND-033'],
  robots_blocks: ['CI-001'], robots_error: ['CI-002'], robots_invalid: ['CI-002'], robots_no_sitemap: ['CI-004'],
  bingbot_blocked: ['AI-001'], canonical_target_bad: ['CI-011'], ssl_invalid: ['HT-001'], ssl_expiring: ['HT-001'],
  http_redirect: ['HT-002'], sitemap_redirect: ['CI-024', 'CI-017'], canonical_not_self: ['CI-012', 'CI-017'], canonical_not_https: ['CI-014'],
  canonical_multiple: ['CI-013'], robots_meta_multiple: ['CI-010'], snippet_blocked: ['AI-002'], viewport_missing: ['HT-008'],
  mixed_content: ['HT-003'], lang_missing: ['QT-013'], url_format: ['KT-007'], home_schema: ['KT-015'],
  canonical_pagination: ['CI-039'], canonical_to_home: ['CI-015'], analytics_missing: ['DL-010'], soft_404: ['CI-046'], host_duplicate: ['CI-028'], sitemap_wrong_host: ['CI-004', 'CI-017'],
  server_error: ['CI-023', 'CI-024', 'CI-017'], no_internal_links: ['KT-002'], bot_redirect: ['CAM-002'], bot_content: ['CAM-001'],
}

export const criteriaOf = (code: IssueCode): string[] => CRITERIA[code] ?? []
const RANK: Record<IssueSeverity, number> = { high: 0, medium: 1, low: 2 }
export const RULE_CATALOG: RuleInfo[] = BASE.map(r => ({ ...r, criteria: criteriaOf(r.code) }))
  .sort((a, b) => RANK[a.severity] - RANK[b.severity])
