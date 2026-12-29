import { canonicalKey, isCannibal, isIndexed, isNoindex, NOT_INDEXED_MIN_AGE_DAYS, queryShares, type AuditPage } from './google-facts'
import type { PageData } from './parse'
import type { SiteChecks } from './site-checks'
import { speedFindings } from './speed-facts'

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
  | 'sitemap_redirect' | 'canonical_not_self' | 'canonical_not_https' | 'canonical_multiple' | 'canonical_target_bad'
  | 'robots_meta_multiple' | 'snippet_blocked' | 'viewport_missing' | 'mixed_content' | 'lang_missing' | 'url_format'
  | 'home_schema' | 'robots_blocks' | 'robots_error' | 'robots_invalid' | 'robots_no_sitemap' | 'bingbot_blocked'
  | 'ssl_invalid' | 'ssl_expiring' | 'http_redirect'
  | 'canonical_pagination' | 'canonical_to_home' | 'analytics_missing' | 'soft_404' | 'host_duplicate'
  | 'sitemap_wrong_host' | 'server_error' | 'no_internal_links' | 'bot_redirect' | 'bot_content'
  | 'content_duplicate' | 'content_empty' | 'h1_length' | 'url_long' | 'image_name'
  | 'article_short' | 'article_headings' | 'article_images' | 'breadcrumb_missing'
  | 'not_indexed' | 'google_canonical_diff' | 'keyword_cannibal'
  | 'speed_lcp' | 'speed_cls' | 'image_heavy'

export interface Issue {
  code: IssueCode
  severity: IssueSeverity
  url: string
  path: string
  message: string
  current: string | null
  /** Có nếu lỗi sửa được bằng cách đổi tiêu đề hoặc mô tả. */
  field?: 'title' | 'description'
  /** Phân biệt các lỗi cùng loại, cùng URL của một web (ví dụ mỗi host một lỗi http hoặc SSL). Dùng để theo dõi tiến độ sửa. */
  subject?: string
}

export const ISSUE_LABEL: Record<IssueCode, string> = {
  http_error: 'Trang lỗi', noindex: 'Bị noindex', title_missing: 'Thiếu tiêu đề', title_length: 'Độ dài tiêu đề',
  title_duplicate: 'Trùng tiêu đề', desc_missing: 'Thiếu mô tả', desc_length: 'Độ dài mô tả', desc_duplicate: 'Trùng mô tả',
  h1_missing: 'Thiếu H1', h1_multiple: 'Nhiều H1', canonical_missing: 'Thiếu canonical',
  canonical_other_host: 'Canonical sang domain khác', og_missing: 'Thiếu thẻ chia sẻ', jsonld_missing: 'Thiếu dữ liệu cấu trúc',
  img_alt: 'Ảnh thiếu alt',
  sitemap_redirect: 'URL trong sitemap bị chuyển hướng', canonical_not_self: 'Canonical không tự trỏ về trang',
  canonical_not_https: 'Canonical không phải https tuyệt đối', canonical_multiple: 'Nhiều thẻ canonical',
  canonical_target_bad: 'Canonical trỏ vào trang hỏng', robots_meta_multiple: 'Nhiều thẻ meta robots',
  snippet_blocked: 'Chặn đoạn trích', viewport_missing: 'Thiếu viewport', mixed_content: 'Tải nội dung qua http',
  lang_missing: 'Thiếu thuộc tính lang', url_format: 'Đường dẫn chưa chuẩn',
  content_duplicate: 'Nội dung giống hệt trang khác', content_empty: 'HTML gần như không có nội dung', h1_length: 'H1 quá dài',
  url_long: 'Đường dẫn quá dài', image_name: 'Tên ảnh không mô tả', article_short: 'Bài viết ngắn', article_headings: 'Bài ít đề mục',
  article_images: 'Bài ít ảnh', breadcrumb_missing: 'Bài thiếu breadcrumb',
  home_schema: 'Trang chủ thiếu schema tổ chức', robots_blocks: 'robots.txt chặn Googlebot',
  robots_error: 'robots.txt lỗi máy chủ', robots_invalid: 'robots.txt không hợp lệ',
  robots_no_sitemap: 'robots.txt khai báo sitemap chưa đúng', bingbot_blocked: 'robots.txt chặn Bingbot',
  ssl_invalid: 'Chứng chỉ SSL có vấn đề', ssl_expiring: 'Chứng chỉ SSL sắp hết hạn',
  http_redirect: 'http chưa chuyển đúng sang https',
  canonical_pagination: 'Trang phân trang canonical về trang khác', canonical_to_home: 'Nhiều trang canonical về trang chủ',
  analytics_missing: 'Không thấy mã đo GA4/GTM', soft_404: 'Trang không tồn tại vẫn trả 200', host_duplicate: 'www và không www cùng trả 200',
  sitemap_wrong_host: 'Sitemap trỏ sang tên miền khác',
  server_error: 'Máy chủ lỗi 5xx', no_internal_links: 'Không có liên kết nội bộ',
  bot_redirect: 'Người dùng và Googlebot đến hai địa chỉ khác nhau', bot_content: 'Googlebot thấy nội dung khác người dùng',
  not_indexed: 'Google chưa index', google_canonical_diff: 'Google chọn canonical khác', keyword_cannibal: 'Nhiều trang tranh một từ khóa',
  speed_lcp: 'Nội dung chính hiện chậm', speed_cls: 'Bố cục bị nhảy', image_heavy: 'Ảnh quá nặng',
}

/** Lỗi của cả website (hiện một lần), không phải của từng trang. */
export const SITE_CODES: ReadonlySet<IssueCode> = new Set<IssueCode>([
  'robots_blocks', 'robots_error', 'robots_invalid', 'robots_no_sitemap', 'bingbot_blocked', 'ssl_invalid', 'ssl_expiring', 'http_redirect',
  'soft_404', 'host_duplicate', 'sitemap_wrong_host', 'bot_redirect', 'bot_content', 'keyword_cannibal',
])
/** Chỉ cần chừng này tên miền lạ xuất hiện riêng cho Googlebot là đáng ngờ. */
export const BOT_ONLY_HOSTS_MIN = 3
/** Từ bao nhiêu trang con cùng canonical về trang chủ thì coi là gộp hàng loạt. */
export const HOME_CANONICAL_MIN = 3
export const SSL_HIGH_DAYS = 7
export const SSL_WARN_DAYS = 14
export const ROBOTS_MAX_BYTES = 500 * 1024
/** Ngưỡng theo tài liệu kế hoạch SEO (thay đổi 031): thông lệ, không phải quy định của Google. */
export const CONTENT_MIN_WORDS = 50
export const H1_MAX = 60
export const URL_PATH_MAX = 70
export const ARTICLE_MIN_WORDS = 1500
export const ARTICLE_MIN_H2 = 3
export const ARTICLE_MIN_IMAGES = 3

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
  sitemap_redirect: 'Ghi thẳng địa chỉ cuối vào sitemap.',
  canonical_not_self: 'Đặt canonical trỏ về chính trang, trừ khi cố ý gộp trang trùng.',
  canonical_not_https: 'Ghi canonical đầy đủ, bắt đầu bằng https://.',
  canonical_multiple: 'Giữ đúng một thẻ canonical (kiểm tra plugin chèn đôi).',
  canonical_target_bad: 'Đổi canonical sang trang trả 200 và được lập chỉ mục.',
  robots_meta_multiple: 'Gộp còn một thẻ meta robots.',
  snippet_blocked: 'Gỡ nosnippet hoặc max-snippet:0 nếu không cố ý.',
  viewport_missing: 'Thêm <meta name="viewport" content="width=device-width, initial-scale=1">.',
  mixed_content: 'Đổi địa chỉ ảnh, script, CSS sang https.',
  lang_missing: 'Thêm lang cho thẻ <html>, ví dụ lang="vi".',
  url_format: 'Trang mới dùng chữ thường không dấu, ngăn cách bằng một gạch ngang. Đổi URL cũ thì phải đặt 301.',
  content_duplicate: 'Viết nội dung riêng cho từng trang. Nếu cố ý làm web một trang thì bỏ các địa chỉ phụ khỏi sitemap.',
  content_empty: 'Để máy chủ trả sẵn nội dung trong HTML (SSR hoặc dựng trước), hoặc viết thêm nội dung nếu trang đang rỗng.',
  h1_length: `Rút H1 còn ${H1_MAX} ký tự trở xuống, giữ ý chính.`,
  url_long: 'Trang mới đặt đường dẫn ngắn. Đổi URL cũ thì phải đặt 301.',
  image_name: 'Đặt tên file ảnh mô tả nội dung, không dấu, nối bằng gạch ngang.',
  article_short: `Bổ sung nội dung có ích cho đủ khoảng ${ARTICLE_MIN_WORDS} từ, không chèn chữ cho đủ số.`,
  article_headings: `Chia bài thành ít nhất ${ARTICLE_MIN_H2} mục bằng thẻ H2.`,
  article_images: `Thêm ảnh minh họa đúng nội dung, ít nhất ${ARTICLE_MIN_IMAGES} ảnh.`,
  breadcrumb_missing: 'Thêm breadcrumb và JSON-LD BreadcrumbList vào giao diện bài viết.',
  home_schema: 'Thêm JSON-LD Organization và WebSite cho trang chủ.',
  robots_blocks: 'Gỡ dòng Disallow đang chặn trang cần lên Google.',
  robots_error: 'Sửa máy chủ để /robots.txt trả 200.',
  robots_invalid: 'Đặt file văn bản /robots.txt trả 200, dưới 500 KiB.',
  robots_no_sitemap: 'Thêm dòng Sitemap: với URL đầy đủ, mở được.',
  bingbot_blocked: 'Gỡ rule chặn Bingbot nếu muốn xuất hiện trên Bing và Copilot.',
  ssl_invalid: 'Cấp lại hoặc gia hạn chứng chỉ cho cả bản www và không www; kiểm tra tự gia hạn.',
  ssl_expiring: 'Kiểm tra cơ chế tự gia hạn trên máy chủ.',
  http_redirect: 'Cấu hình 301 một bước từ http sang địa chỉ https chính.',
  canonical_pagination: 'Mỗi trang trong chuỗi phân trang canonical về chính nó.',
  canonical_to_home: 'Đặt canonical của từng trang về chính nó; chỉ gộp khi nội dung trùng thật.',
  analytics_missing: 'Gắn tag GA4 (trực tiếp hoặc qua Tag Manager) cho mọi trang.',
  soft_404: 'Trả mã 404 cho địa chỉ không tồn tại.',
  host_duplicate: 'Chọn một bản làm chính và 301 bản còn lại về đó.',
  sitemap_wrong_host: 'Đặt đúng địa chỉ web trong cấu hình tạo sitemap và robots.txt (hay gặp: biến môi trường còn là localhost lúc build), rồi build lại.',
  server_error: 'Xem log máy chủ và sửa lỗi; Google gặp 5xx nhiều lần sẽ giảm quét và bỏ trang.',
  no_internal_links: 'Dùng thẻ <a href="..."> thật cho menu và liên kết, không chỉ nút bấm bằng JavaScript.',
  bot_redirect: 'Kiểm tra ngay chuyển hướng trên máy chủ và mã lạ: dấu hiệu web bị chèn mã.',
  bot_content: 'Mở trang bằng công cụ Kiểm tra URL của Search Console và rà mã lạ: dấu hiệu web bị chèn mã.',
  not_indexed: 'Xem lý do Google đưa ra, sửa nguyên nhân (nội dung trùng hoặc mỏng, thiếu canonical, thiếu liên kết) rồi yêu cầu lập chỉ mục trong Search Console.',
  google_canonical_diff: 'So hai địa chỉ: gộp nội dung trùng (301) hoặc làm trang khác biệt rõ, thống nhất canonical, liên kết nội bộ và sitemap.',
  keyword_cannibal: 'Chọn một trang chính cho từ khóa; gộp trang còn lại (301) hoặc đổi nội dung, tiêu đề sang chủ đề khác và liên kết về trang chính.',
  speed_lcp: 'Làm ảnh hoặc khối lớn đầu trang tải sớm và nhẹ hơn, giảm CSS và script chặn hiển thị, rút thời gian máy chủ phản hồi.',
  speed_cls: 'Khai báo sẵn kích thước cho ảnh, video, khung nhúng; chừa chỗ cho banner và nội dung chèn sau.',
  image_heavy: 'Nén ảnh, dùng WebP hoặc AVIF và đúng kích thước hiển thị, để mỗi ảnh còn từ 100 KB trở xuống.',
}

const RANK: Record<IssueSeverity, number> = { high: 0, medium: 1, low: 2 }
const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, '') } catch { return null } }
const key = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim()

const ORG_TYPE = /Organization$|Business$|^Corporation$|Store$/
/** So đường dẫn: bỏ dấu / cuối, không phân biệt cách mã hóa. */
const pathOf = (u: URL) => { const p = u.pathname.replace(/\/+$/, ''); try { return decodeURIComponent(p) } catch { return p } }

function siteIssues(site: SiteChecks): Issue[] {
  const out: Issue[] = []
  const add = (code: IssueCode, severity: IssueSeverity, path: string, message: string, current: string | null = null, subject?: string) =>
    out.push({ code, severity, url: new URL(path, site.origin).href, path, message, current, ...(subject ? { subject } : {}) })
  const r = site.robots
  if (r.status === null || r.status >= 500) add('robots_error', 'high', '/robots.txt', r.status ? `/robots.txt trả mã ${r.status}` : 'Không tải được /robots.txt')
  else if (r.status !== 200 || r.html || r.bytes > ROBOTS_MAX_BYTES) {
    add('robots_invalid', 'medium', '/robots.txt', r.status !== 200 ? `/robots.txt trả mã ${r.status}` : r.html ? '/robots.txt trả về trang HTML' : '/robots.txt lớn hơn 500 KiB')
  } else {
    const bad = r.sitemaps.find(s => !s.absolute || (s.status !== null && s.status !== 200))
    if (!r.sitemaps.length) add('robots_no_sitemap', 'low', '/robots.txt', 'Không có dòng Sitemap:')
    else if (bad) add('robots_no_sitemap', 'low', '/robots.txt', bad.absolute ? `Sitemap khai báo trả mã ${bad.status}` : 'Dòng Sitemap: không phải URL đầy đủ', bad.value)
  }
  if (r.blockedGoogle.length) add('robots_blocks', 'high', '/robots.txt', 'Googlebot không được đọc một số trang trong sitemap', r.blockedGoogle.join(', '))
  if (r.blockedBing.length) add('bingbot_blocked', 'high', '/robots.txt', 'Bingbot không được đọc một số trang trong sitemap', r.blockedBing.join(', '))

  if (site.foreign?.robots.length) {
    add('sitemap_wrong_host', 'high', '/robots.txt', 'Dòng Sitemap: trong robots.txt trỏ sang tên miền khác', site.foreign.robots.join(', '))
  }
  if (site.foreign?.sitemapCount) {
    add('sitemap_wrong_host', 'high', '/sitemap.xml', `Sitemap có ${site.foreign.sitemapCount} địa chỉ thuộc tên miền khác`, site.foreign.sitemap.join(', '))
  }

  const d = site.disguise
  if (d) {
    const bare = (u: string) => u.replace('://www.', '://').replace(/[?#].*$/, '').replace(/\/+$/, '')
    if (bare(d.userUrl) !== bare(d.botUrl)) {
      add('bot_redirect', 'high', '/', `Khách từ Google đến ${d.userUrl}, Googlebot đến ${d.botUrl}`)
    }
    if (d.userTitle !== d.botTitle) add('bot_content', 'high', '/', 'Tiêu đề trang chủ khác nhau giữa người dùng và Googlebot', `${d.userTitle ?? '(trống)'} → ${d.botTitle ?? '(trống)'}`)
    else if (d.botOnlyHosts.length >= BOT_ONLY_HOSTS_MIN) {
      add('bot_content', 'high', '/', 'Có liên kết ra ngoài chỉ Googlebot nhìn thấy', d.botOnlyHosts.join(', '))
    }
  }

  for (const c of site.certs) {
    if (c.error || (c.daysLeft !== null && c.daysLeft <= SSL_HIGH_DAYS)) {
      add('ssl_invalid', 'high', '/', c.error ? `${c.host}: chứng chỉ không hợp lệ` : `${c.host}: chứng chỉ còn ${c.daysLeft} ngày`, c.error, c.host)
    } else if (c.daysLeft !== null && c.daysLeft <= SSL_WARN_DAYS) add('ssl_expiring', 'medium', '/', `${c.host}: chứng chỉ còn ${c.daysLeft} ngày`, null, c.host)
  }
  for (const h of site.http.filter(x => !x.ok)) {
    const permanentHttps = (h.status === 301 || h.status === 308) && /^https:/i.test(h.location ?? '')
    add('http_redirect', 'medium', '/', permanentHttps
      ? `http://${h.host} chuyển sang một địa chỉ khác địa chỉ chính ${new URL(site.origin).hostname}`
      : `http://${h.host} trả ${h.status}, chưa chuyển một bước 301/308 sang https`, h.location, h.host)
  }
  if (site.missingStatus === 200) add('soft_404', 'medium', '/', 'Mở một địa chỉ không tồn tại vẫn nhận mã 200')
  if (site.otherHost?.status === 200) {
    add('host_duplicate', 'medium', '/', `${site.otherHost.host} trả 200 thay vì chuyển về ${new URL(site.origin).hostname}`)
  }
  return out
}

const isHomePath = (u: URL) => /^(\/demo-site)?$/.test(pathOf(u))
/** Số trang của chuỗi phân trang (?page=2 hoặc /page/2); 1 nếu không phải. */
const pageNumber = (u: URL) => Number(u.searchParams.get('page') ?? /\/page\/(\d+)$/.exec(pathOf(u))?.[1] ?? 1)
const urlOrNull = (s: string) => { try { return new URL(s) } catch { return null } }
/** Một lỗi cho mỗi từ khóa, tính là lỗi chung của web: trang đứng đầu đổi qua lại không làm đổi vị trí lỗi. */
function cannibalIssues(pages: AuditPage[]): Issue[] {
  const from = pages.find(p => p.google?.siteQueries.length)
  const host = from && hostOf(from.url)
  if (!host) return []
  const show = (u: string) => { const x = urlOrNull(u); if (!x) return u; const s = x.pathname + x.search; try { return decodeURI(s) } catch { return s } }
  return queryShares(from.google!.siteQueries).filter(isCannibal).sort((a, b) => b.impressions - a.impressions).map((q): Issue => {
    const list = q.pages.slice(0, 4).map(p => `${show(p.page)} (${p.impressions} hiển thị, ${p.clicks} click, vị trí ${p.position.toFixed(1)})`).join('; ')
    const more = q.pages.length > 4 ? `; và ${q.pages.length - 4} trang khác` : ''
    return {
      code: 'keyword_cannibal', severity: 'medium', url: `https://${host}/`, path: '/', subject: q.query,
      message: `Từ khóa "${q.query}" (${q.impressions} hiển thị trong 28 ngày) bị ${q.pages.length} trang cùng tranh: ${list}${more}`,
      current: q.query,
    }
  })
}

/** Trang con (không phải trang chủ) khai canonical về trang chủ cùng website. */
const pointsHome = (p: PageData) => {
  const c = p.canonical ? urlOrNull(p.canonical) : null
  const u = urlOrNull(p.url)
  return !!c && !!u && hostOf(c.href) === hostOf(u.href) && isHomePath(c) && !isHomePath(u)
}

export function findIssues(pages: PageData[], site?: SiteChecks | null): Issue[] {
  const out: Issue[] = []
  const count = (f: (p: PageData) => string | null) => {
    const m = new Map<string, number>()
    for (const p of pages) { const v = f(p); if (v) m.set(key(v), (m.get(key(v)) ?? 0) + 1) }
    return m
  }
  const toHome = pages.filter(pointsHome).length
  const titles = count(p => p.title)
  const descs = count(p => p.description)

  // Gom trang theo (web, mã băm nội dung). Đếm theo địa chỉ cuối: hai địa chỉ chuyển hướng về một trang không phải trùng.
  const contentKey = (p: PageData) => (!p.error && p.status !== null && p.status < 400 && p.extra?.contentHash && (p.extra.words ?? 0) >= CONTENT_MIN_WORDS
    ? `${hostOf(p.url)}|${p.extra.contentHash}` : null)
  const finalOf = (p: PageData) => p.extra?.finalUrl ?? p.url
  const sameContent = new Map<string, Map<string, string>>()   // mã → (địa chỉ cuối → đường dẫn)
  for (const p of pages) {
    const k = contentKey(p)
    if (k) sameContent.set(k, (sameContent.get(k) ?? new Map()).set(finalOf(p), p.path))
  }

  if (site) out.push(...siteIssues(site))
  out.push(...cannibalIssues(pages))
  const badTarget = new Map((site?.badCanonicals ?? []).map(b => [b.target, b.reason]))

  for (const p of pages) {
    const add = (code: IssueCode, severity: IssueSeverity, message: string, current: string | null = null, field?: Issue['field']) =>
      out.push({ code, severity, url: p.url, path: p.path, message, current, field })

    if (p.error || p.status === null || p.status >= 400) {
      add(p.status && p.status >= 500 ? 'server_error' : 'http_error', 'high', p.status && p.status >= 400 ? `Trang trả mã ${p.status}` : `Không đọc được trang: ${p.error}`, p.error ?? String(p.status))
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

    if (p.robots && /\bnosnippet\b|max-snippet\s*:\s*0(?!\d)/i.test(p.robots)) add('snippet_blocked', 'medium', 'Trang không cho hiện đoạn trích', p.robots)
    let url: URL | null = null
    try { url = new URL(p.url) } catch { /* địa chỉ lạ: bỏ các luật theo URL */ }
    // Các luật của thay đổi 031 chỉ chạy trên bản quét đã có dữ kiện mới, để bản quét cũ không tự sinh lỗi.
    const scanned031 = p.extra?.words !== undefined
    if (url) {
      const path = pathOf(url).normalize('NFC')
      const wrong = [
        /_|\p{Lu}/u.test(path) && 'gạch dưới hoặc chữ hoa',
        scanned031 && path.includes('--') && 'hai gạch ngang liền nhau',
        scanned031 && path.endsWith('-') && 'gạch ngang ở cuối',
        scanned031 && /[\u0300-\u0303\u0306\u0309\u031b\u0323\u0302]|đ/i.test(path.normalize('NFD')) && 'dấu tiếng Việt',
      ].filter(Boolean)
      if (wrong.length) add('url_format', 'low', `Đường dẫn có ${wrong.join(', ')}`, p.path)
      if (scanned031 && path.length > URL_PATH_MAX) add('url_long', 'low', `Đường dẫn ${path.length} ký tự (nên tối đa ${URL_PATH_MAX})`, p.path)
    }
    if (url && isHomePath(url) && !(p.jsonld.some(t => ORG_TYPE.test(t)) && p.jsonld.includes('WebSite'))) {
      add('home_schema', 'low', 'Trang chủ thiếu schema Organization hoặc WebSite', p.jsonld.join(', ') || null)
    }
    if (p.canonical && badTarget.has(p.canonical)) add('canonical_target_bad', 'high', `Trang đích của canonical ${badTarget.get(p.canonical)}`, p.canonical)

    const { google, sitemapSince, speed } = p as AuditPage
    for (const f of speedFindings(speed ?? [])) add(f.code, f.severity, f.message, f.current)
    const index = google?.index
    if (index?.googleCanonical && p.canonical && !isNoindex(p.robots) && canonicalKey(index.googleCanonical) !== canonicalKey(p.canonical)) {
      add('google_canonical_diff', 'medium', `Google chọn canonical ${index.googleCanonical}, web khai báo ${p.canonical}`, index.googleCanonical)
    }

    const x = p.extra
    if (!x || !url) continue
    // Tuổi của địa chỉ trong sitemap so với ngày hỏi Google (không đọc đồng hồ).
    const tooNew = !!index && !!sitemapSince && Date.parse(index.checkedAt) - Date.parse(sitemapSince) < NOT_INDEXED_MIN_AGE_DAYS * 86_400_000
    if (index && !isIndexed(index.verdict) && x.inSitemap && !isNoindex(p.robots) && !tooNew) {
      add('not_indexed', isHomePath(url) ? 'high' : 'medium', `Google chưa lập chỉ mục trang này${index.coverageState ? `: ${index.coverageState}` : ''}`, index.coverageState)
    }
    if (x.words !== undefined) {
      const longH1 = p.h1.find(h => h.normalize('NFC').length > H1_MAX)
      if (longH1) add('h1_length', 'low', `H1 ${longH1.normalize('NFC').length} ký tự (nên tối đa ${H1_MAX})`, longH1)

      const k = contentKey(p)
      const group = k ? sameContent.get(k)! : null
      if (group && group.size > 1) {
        const others = [...group].filter(([final]) => final !== finalOf(p)).map(([, path]) => path)
        add('content_duplicate', 'high', `Phần chữ giống hệt ${others.length} trang khác của web`, others.slice(0, 3).join(', '))
      }
      if (x.words < CONTENT_MIN_WORDS && !(p.robots && /\bnoindex\b|\bnone\b/i.test(p.robots))) {
        add('content_empty', 'medium', `HTML máy chủ trả về chỉ có ${x.words} từ (không tính menu, đầu trang, chân trang)`)
      }
      if (x.badImageNames?.length) add('image_name', 'low', `${x.badImageNames.length} tên ảnh không mô tả`, x.badImageNames.slice(0, 5).join(', '))

      if (x.article && !isHomePath(url)) {
        if (x.words < ARTICLE_MIN_WORDS) add('article_short', 'low', `Bài viết có ${x.words} từ (nên từ ${ARTICLE_MIN_WORDS})`)
        if (x.h2 !== undefined && x.h2 < ARTICLE_MIN_H2) add('article_headings', 'low', `Bài viết có ${x.h2} thẻ H2 (nên từ ${ARTICLE_MIN_H2})`)
        if (x.contentImages !== undefined && x.contentImages < ARTICLE_MIN_IMAGES) {
          add('article_images', 'low', `Bài viết có ${x.contentImages} ảnh trong nội dung (nên từ ${ARTICLE_MIN_IMAGES})`)
        }
        if (x.breadcrumb === false) add('breadcrumb_missing', 'low', 'Bài viết không có breadcrumb trong HTML lẫn JSON-LD')
      }
    }
    const final = new URL(x.finalUrl ?? p.url)
    if (x.inSitemap && final.href !== url.href) add('sitemap_redirect', 'medium', 'URL trong sitemap chuyển sang địa chỉ khác', final.href)
    if (p.canonical && hostOf(p.canonical) === hostOf(p.url)) {
      const c = new URL(p.canonical)
      const self = pathOf(c) === pathOf(final) && (c.search === final.search || c.search === '')
      if (pageNumber(final) > 1 && pageNumber(c) !== pageNumber(final)) {
        add('canonical_pagination', 'medium', `Trang phân trang số ${pageNumber(final)} canonical về trang khác`, p.canonical)
      } else if (toHome >= HOME_CANONICAL_MIN && pointsHome(p)) {
        add('canonical_to_home', 'high', `${toHome} trang đã quét cùng canonical về trang chủ`, p.canonical)
      } else if (!self) add('canonical_not_self', 'medium', 'Canonical trỏ sang trang khác trong website', p.canonical)
    }
    if (x.internalLinks === 0) add('no_internal_links', 'medium', 'HTML không có thẻ <a href> nào trỏ tới trang trong website')
    if (x.analytics === false) add('analytics_missing', 'medium', 'HTML không có mã GA4 hoặc Google Tag Manager')
    if (x.rawCanonical && url.protocol === 'https:' && !/^https:\/\//i.test(x.rawCanonical)) {
      add('canonical_not_https', 'medium', 'Canonical viết tương đối hoặc dùng http', x.rawCanonical)
    }
    if (x.canonicalCount > 1) add('canonical_multiple', 'medium', `Trang có ${x.canonicalCount} thẻ canonical`)
    if (x.robotsMetaCount > 1) add('robots_meta_multiple', 'medium', `Trang có ${x.robotsMetaCount} thẻ meta robots`, p.robots)
    if (!x.viewport) add('viewport_missing', 'medium', 'Không có viewport width=device-width')
    if (x.mixed > 0) add('mixed_content', 'medium', `${x.mixed} tài nguyên tải qua http`)
    if (!x.lang) add('lang_missing', 'low', 'Thẻ <html> không có lang')
  }
  return out.sort((a, b) => RANK[a.severity] - RANK[b.severity] || a.path.localeCompare(b.path))
}

export const countBySeverity = (issues: Issue[]) => ({
  high: issues.filter(i => i.severity === 'high').length,
  medium: issues.filter(i => i.severity === 'medium').length,
  low: issues.filter(i => i.severity === 'low').length,
})
