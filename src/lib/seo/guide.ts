// Hướng dẫn chi tiết cho từng loại lỗi, hiện ở trang chi tiết loại lỗi (thay đổi 027).
// Chỉ ghi phần kỹ thuật đặc thù của lỗi; phần "ai làm gì" theo cách 1, 2, 3 do giao diện tự thêm.
import type { IssueCode } from './rules'

export interface IssueGuide {
  /** Lỗi này là gì và vì sao ảnh hưởng. */
  why: string
  steps: string[]
  /** Dấu hiệu cho thấy đã sửa xong. */
  verify: string
}

const TITLE_STEPS = ['Viết tiêu đề 15–65 ký tự, đặt từ khóa chính ở đầu, mỗi trang một tiêu đề riêng không trùng trang khác.',
  'Web đã cài gói: nhập vào ô "Duyệt và áp dụng" ngay dưới trang bị lỗi rồi bấm áp dụng. Web chưa cài gói: sửa thẻ <title> trong hệ thống quản trị nội dung hoặc mã nguồn.']
const DESC_STEPS = ['Viết mô tả 50–160 ký tự tóm tắt đúng nội dung trang, có từ khóa chính và một lời kêu gọi nhẹ (ví dụ "Xem báo giá").',
  'Web đã cài gói: nhập vào ô "Duyệt và áp dụng" ngay dưới trang bị lỗi. Web chưa cài gói: sửa thẻ meta description trong CMS hoặc mã nguồn.']
const SELF_CANONICAL = ['Đặt thẻ canonical của từng trang trỏ về chính địa chỉ https của trang đó (đầy đủ, có https).',
  'Web đã cài gói: bấm Sửa ở từng trang, hoặc dùng Sửa hàng loạt. Web chưa cài gói: sửa trong CMS (Rank Math, Yoast có mục canonical) hoặc mã nguồn.']

export const GUIDE: Partial<Record<IssueCode, IssueGuide>> = {
  http_error: {
    why: 'Trang trả mã lỗi (404, 410...) hoặc không tải được. Google không lập chỉ mục trang này và người dùng vào là gặp trang chết.',
    steps: ['Mở địa chỉ trong trình duyệt để xác nhận lỗi.', 'Nếu trang bị xóa nhầm: khôi phục lại.',
      'Nếu chủ ý xóa: chuyển hướng 301 sang trang thay thế gần nhất, hoặc để 404 và gỡ khỏi sitemap.', 'Sửa các link nội bộ còn trỏ tới địa chỉ này.'],
    verify: 'Quét lại: địa chỉ trả 200, hoặc đã gỡ khỏi sitemap và không còn link trỏ tới.',
  },
  server_error: {
    why: 'Máy chủ trả lỗi 5xx. Google gặp lỗi này nhiều lần sẽ giảm tần suất đọc web và có thể bỏ trang khỏi kết quả.',
    steps: ['Xem log máy chủ và log ứng dụng tại thời điểm quét để tìm nguyên nhân.', 'Sửa lỗi (thường là lỗi mã, hết bộ nhớ, truy vấn chậm hoặc dịch vụ phụ thuộc bị chết).', 'Nếu lỗi chập chờn: kiểm tra tài nguyên hosting và thêm giám sát.'],
    verify: 'Quét lại: trang trả 200 ổn định ở nhiều lần quét.',
  },
  noindex: {
    why: 'Trang yêu cầu Google không lập chỉ mục, nên không bao giờ xuất hiện trên kết quả tìm kiếm.',
    steps: ['Xác định noindex có chủ ý không (trang cảm ơn, giỏ hàng, tìm kiếm nội bộ thì nên giữ).',
      'Nếu không chủ ý: bỏ thẻ meta robots noindex hoặc header X-Robots-Tag. WordPress: kiểm Cài đặt → Đọc ("Ngăn công cụ tìm kiếm...") và mục Nâng cao của Rank Math hoặc Yoast ở trang đó.',
      'Web đã cài gói: nút Sửa đặt trang về cho phép lập chỉ mục.', 'Vào Search Console → Kiểm tra URL → Yêu cầu lập chỉ mục.'],
    verify: 'Quét lại hết lỗi, và Kiểm tra URL trong Search Console cho kết quả "Có thể lập chỉ mục".',
  },
  title_missing: { why: 'Trang không có tiêu đề. Google tự đặt (thường kém), ảnh hưởng xếp hạng và tỉ lệ người bấm vào.', steps: TITLE_STEPS, verify: 'Quét lại: trang có tiêu đề và không còn xuất hiện ở loại lỗi này.' },
  title_length: { why: 'Tiêu đề quá ngắn hoặc quá dài (ngưỡng 15–65 ký tự là quy ước phổ biến). Tiêu đề dài bị cắt trên kết quả tìm kiếm.', steps: TITLE_STEPS, verify: 'Quét lại: độ dài nằm trong 15–65 ký tự.' },
  title_duplicate: { why: 'Nhiều trang dùng cùng một tiêu đề, Google khó phân biệt trang nào phục vụ truy vấn nào.', steps: ['Mở danh sách trang trùng ở bên dưới, viết tiêu đề riêng nêu đúng chủ đề từng trang.', ...TITLE_STEPS], verify: 'Quét lại: không còn trang nào chung tiêu đề.' },
  desc_missing: { why: 'Trang không có mô tả. Google tự trích một đoạn bất kỳ, thường không hấp dẫn người bấm.', steps: DESC_STEPS, verify: 'Quét lại: trang có mô tả trong 50–160 ký tự.' },
  desc_length: { why: 'Mô tả quá ngắn hoặc quá dài (ngưỡng 50–160 ký tự) nên bị cắt hoặc kém hấp dẫn.', steps: DESC_STEPS, verify: 'Quét lại: độ dài nằm trong 50–160 ký tự.' },
  desc_duplicate: { why: 'Nhiều trang cùng một mô tả, mất cơ hội thu hút người bấm đúng nhu cầu.', steps: ['Viết mô tả riêng cho từng trang trùng.', ...DESC_STEPS], verify: 'Quét lại: không còn trang chung mô tả.' },
  h1_missing: {
    why: 'Trang không có thẻ H1 nên mất tín hiệu chủ đề chính của trang đối với Google và người đọc.',
    steps: ['Thêm đúng một thẻ H1 nêu chủ đề chính của trang, có từ khóa chính, ngắn gọn (khoảng 60 ký tự trở xuống).', 'Sửa trong CMS (khối tiêu đề của trang) hoặc trong mã giao diện. Dashboard chưa sửa H1 được.'],
    verify: 'Quét lại: trang có đúng một H1.',
  },
  h1_multiple: {
    why: 'Trang có nhiều thẻ H1, làm loãng chủ đề chính.',
    steps: ['Giữ một H1 cho chủ đề chính.', 'Đổi các H1 còn lại thành H2 hoặc H3 (thường là tiêu đề của khối giao diện, banner, chân trang).', 'Kiểm tra lại giao diện sau khi đổi để không vỡ kiểu chữ.'],
    verify: 'Quét lại: trang có đúng một H1.',
  },
  canonical_missing: { why: 'Trang không khai báo canonical, Google tự chọn bản chính khi có địa chỉ trùng (có tham số, http/https, www).', steps: SELF_CANONICAL, verify: 'Quét lại: mỗi trang có canonical trỏ về chính nó.' },
  canonical_not_self: { why: 'Canonical của trang trỏ sang trang khác. Nếu không chủ ý thì Google sẽ bỏ trang này khỏi chỉ mục.', steps: ['Xác định có chủ ý gộp trang vào trang khác không (nội dung trùng thật).', ...SELF_CANONICAL], verify: 'Quét lại: canonical của trang trỏ về chính nó.' },
  canonical_other_host: { why: 'Canonical trỏ sang tên miền khác. Google sẽ coi web kia mới là bản chính và có thể bỏ trang này.', steps: ['Kiểm tra có chủ ý không (bài đăng lại, đối tác). Nếu không, đây thường là sai cấu hình.', ...SELF_CANONICAL], verify: 'Quét lại: canonical cùng tên miền với trang.' },
  canonical_not_https: { why: 'Canonical không phải địa chỉ https tuyệt đối. Google có thể chọn bản http hoặc đường dẫn tương đối sai.', steps: ['Đổi canonical thành địa chỉ đầy đủ bắt đầu bằng https://.', ...SELF_CANONICAL.slice(1)], verify: 'Quét lại: canonical là địa chỉ https đầy đủ.' },
  canonical_multiple: { why: 'Trang có nhiều thẻ canonical. Google bỏ qua cả hai khi chúng mâu thuẫn.', steps: ['Tìm nơi sinh thêm thẻ canonical (thường là theme cộng thêm plugin SEO).', 'Giữ một thẻ duy nhất, tắt phần còn lại.'], verify: 'Quét lại: mỗi trang có đúng một canonical.' },
  canonical_target_bad: { why: 'Canonical trỏ tới địa chỉ lỗi hoặc bị chuyển hướng, nên Google không dùng được.', steps: ['Mở địa chỉ canonical để xem lỗi (404, chuyển hướng).', 'Đổi canonical sang địa chỉ trả 200 trực tiếp, thường là chính trang.'], verify: 'Quét lại: canonical trỏ tới địa chỉ trả 200.' },
  canonical_pagination: { why: 'Trang phân trang canonical về trang khác (thường trang 1), nên các trang sau không được lập chỉ mục.', steps: ['Mỗi trang trong chuỗi phân trang canonical về chính nó.', ...SELF_CANONICAL.slice(1)], verify: 'Quét lại: mỗi trang phân trang tự trỏ về mình.' },
  canonical_to_home: { why: 'Nhiều trang canonical về trang chủ, Google hiểu là chúng trùng trang chủ và bỏ khỏi chỉ mục.', steps: ['Kiểm trước: mở vài trang để chắc mỗi trang có nội dung riêng. Nếu trang giống hệt trang chủ thì chưa đổi canonical; viết nội dung riêng hoặc bỏ địa chỉ đó khỏi sitemap.', 'Đặt canonical từng trang về chính nó; chỉ gộp về trang chủ khi nội dung trùng thật.', ...SELF_CANONICAL.slice(1)], verify: 'Quét lại: các trang không còn canonical về trang chủ.' },
  og_missing: {
    why: 'Thiếu thẻ chia sẻ (Open Graph). Khi dán link lên Facebook, Zalo, Messenger sẽ không có tiêu đề và ảnh đẹp.',
    steps: ['Thêm og:title, og:description, og:image (ảnh khoảng 1200×630) và og:url cho mỗi trang.', 'Web đã cài gói: bấm Sửa để thêm thẻ chia sẻ tự động từ tiêu đề trang kèm ảnh mặc định. Web chưa cài gói: dùng plugin SEO (Rank Math, Yoast) hoặc khai báo trong mã.', 'Kiểm bằng công cụ Sharing Debugger của Facebook.'],
    verify: 'Quét lại: trang có thẻ chia sẻ; dán link thử thấy tiêu đề và ảnh.',
  },
  jsonld_missing: {
    why: 'Trang chưa có dữ liệu cấu trúc (JSON-LD), mất cơ hội hiển thị kết quả phong phú (sao đánh giá, câu hỏi, đường dẫn...).',
    steps: ['Chọn loại phù hợp với trang: Article, Product, FAQPage, BreadcrumbList, Organization.', 'Thêm khối JSON-LD vào trang (plugin SEO hoặc mã giao diện).', 'Kiểm tra bằng Rich Results Test của Google.'],
    verify: 'Quét lại: trang có JSON-LD; Rich Results Test không báo lỗi.',
  },
  home_schema: {
    why: 'Trang chủ thiếu schema Organization hoặc WebSite, ảnh hưởng việc Google hiểu thương hiệu (entity) và hiển thị ô tìm kiếm.',
    steps: ['Thêm JSON-LD Organization (tên, logo, địa chỉ, liên hệ, link mạng xã hội) và WebSite cho trang chủ.', 'Thông tin phải trùng với hồ sơ Google Business Profile nếu có.', 'Kiểm bằng Rich Results Test.'],
    verify: 'Quét lại: không còn lỗi thiếu schema ở trang chủ.',
  },
  img_alt: {
    why: 'Ảnh thiếu văn bản thay thế (alt), ảnh hưởng khả năng tiếp cận và việc ảnh xuất hiện trên Google Hình ảnh.',
    steps: ['Thêm alt mô tả ngắn đúng nội dung ảnh (có thể kèm từ khóa nếu tự nhiên), không nhồi từ khóa.', 'Ảnh chỉ để trang trí thì để alt rỗng (alt="").', 'Sửa trong thư viện ảnh của CMS hoặc thẻ <img> trong mã.'],
    verify: 'Quét lại: số ảnh thiếu alt về 0.',
  },
  sitemap_redirect: { why: 'Địa chỉ trong sitemap bị chuyển hướng. Sitemap nên chỉ chứa địa chỉ trả 200 trực tiếp.', steps: ['Thay địa chỉ trong sitemap bằng địa chỉ đích cuối cùng.', 'Cấu hình sinh sitemap để dùng đúng địa chỉ chính (https, đúng www hay không).'], verify: 'Quét lại: không còn địa chỉ trong sitemap bị chuyển hướng.' },
  robots_meta_multiple: { why: 'Trang có nhiều thẻ meta robots mâu thuẫn nhau; Google áp dụng chỉ dẫn hạn chế nhất.', steps: ['Tìm nơi sinh các thẻ robots (theme, plugin SEO).', 'Giữ một thẻ với chỉ dẫn đúng ý.'], verify: 'Quét lại: trang có một thẻ robots.' },
  snippet_blocked: { why: 'Trang chặn đoạn trích (nosnippet, max-snippet nhỏ) nên Google không hiện mô tả.', steps: ['Xác định có chủ ý không.', 'Nếu không: bỏ chỉ dẫn nosnippet/max-snippet khỏi meta robots hoặc header. Web đã cài gói: nút Sửa.'], verify: 'Quét lại: không còn chặn đoạn trích.' },
  viewport_missing: { why: 'Thiếu thẻ viewport nên trang hiển thị kém trên điện thoại, ảnh hưởng xếp hạng di động.', steps: ['Thêm <meta name="viewport" content="width=device-width, initial-scale=1"> vào phần head.', 'Kiểm tra giao diện trên điện thoại.'], verify: 'Quét lại: trang có thẻ viewport.' },
  mixed_content: { why: 'Trang https nạp tài nguyên (ảnh, script) qua http, trình duyệt cảnh báo hoặc chặn.', steps: ['Tìm các địa chỉ http:// trong trang (xem tab Console của trình duyệt).', 'Đổi sang https:// hoặc đường dẫn tương đối.', 'WordPress: đổi địa chỉ trong nội dung bằng plugin tìm và thay.'], verify: 'Quét lại: không còn tài nguyên http trên trang https.' },
  lang_missing: { why: 'Thiếu thuộc tính ngôn ngữ của trang (lang), công cụ đọc và Google khó xác định ngôn ngữ.', steps: ['Thêm lang="vi" vào thẻ <html> (hoặc ngôn ngữ đúng của trang).'], verify: 'Quét lại: thẻ html có lang.' },
  content_duplicate: {
    why: 'Nhiều địa chỉ trả cùng một phần chữ. Google chỉ chọn một bản để lập chỉ mục, các trang còn lại gần như không lên kết quả.',
    steps: ['Mở trang này và các trang được nêu ở thông báo lỗi để xác nhận nội dung giống nhau.',
      'Nếu trình duyệt thấy khác nhau: nội dung riêng chỉ hiện bằng JavaScript; để máy chủ trả sẵn nội dung đó trong HTML.',
      'Nếu giống thật: viết nội dung riêng cho từng trang, hoặc chuyển hướng 301 về một trang.',
      'Nếu cố ý làm web một trang: bỏ các địa chỉ phụ khỏi sitemap, không cần viết thêm. Đừng đổi canonical của từng trang trùng về chính nó.'],
    verify: 'Quét lại: không còn trang nào chung phần chữ.',
  },
  content_empty: {
    why: 'HTML máy chủ trả về gần như không có chữ. Trang có thể rỗng, hoặc nội dung chỉ hiện bằng JavaScript nên bot đọc lần đầu không thấy.',
    steps: ['Dùng "Xem nguồn trang" để kiểm chữ có trong HTML không.', 'Kiểm bằng Kiểm tra URL trong Search Console xem Google thấy gì sau khi dựng trang.',
      'Nội dung chỉ hiện bằng JavaScript: bật dựng phía máy chủ (SSR) hoặc dựng trước. Trang rỗng: viết nội dung, hoặc bỏ khỏi sitemap.'],
    verify: 'Quét lại: trang có từ 50 từ trở lên trong HTML.',
  },
  h1_length: { why: 'H1 quá dài (theo tài liệu kế hoạch: tối đa 60 ký tự) làm chủ đề chính kém rõ.', steps: ['Rút H1 còn 60 ký tự trở xuống, giữ từ khóa chính; phần giải thích chuyển xuống đoạn mở đầu.', 'Sửa trong CMS hoặc mã giao diện. Dashboard chưa sửa H1 được.'], verify: 'Quét lại: H1 dài tối đa 60 ký tự.' },
  url_long: { why: 'Đường dẫn quá dài khó đọc, khó chia sẻ. Mốc 70 ký tự lấy từ tài liệu kế hoạch.', steps: ['Trang mới: đặt đường dẫn ngắn, chỉ giữ từ chính.', 'Trang cũ đang có người vào thì cân nhắc trước khi đổi. Nếu đổi: chuyển hướng 301 từ địa chỉ cũ, cập nhật link nội bộ và sitemap.'], verify: 'Quét lại: phần sau tên miền dài tối đa 70 ký tự.' },
  image_name: { why: 'Tên file ảnh kiểu IMG_1234 hay chuỗi mã không cho Google biết ảnh nói về gì.', steps: ['Đổi tên file thành mô tả ngắn, không dấu, nối bằng gạch ngang (ví dụ van-phong-luat-su.webp).', 'Tải lên lại trong thư viện ảnh và thay ảnh trong trang; kiểm không còn chỗ nào trỏ tới file cũ.'], verify: 'Quét lại: không còn tên ảnh bị nêu.' },
  article_short: { why: 'Bài viết dưới 1.500 từ, ngắn hơn chuẩn trong tài liệu kế hoạch (không phải quy định của Google).', steps: ['Xem bài đã trả lời đủ câu hỏi của người đọc chưa, bổ sung phần còn thiếu.', 'Không chèn chữ lặp cho đủ số. Nếu trang không phải bài viết, sửa khai báo loại trang (og:type, JSON-LD).'], verify: 'Quét lại: bài từ 1.500 từ trở lên.' },
  article_headings: { why: 'Bài viết ít đề mục, khó đọc lướt và khó hiểu cấu trúc.', steps: ['Chia bài thành ít nhất 3 phần, mỗi phần có một thẻ H2 nêu đúng ý.', 'Dùng thẻ H2 thật, không chỉ tô đậm chữ.'], verify: 'Quét lại: bài có từ 3 thẻ H2.' },
  article_images: { why: 'Bài viết ít ảnh minh họa theo chuẩn trong tài liệu kế hoạch.', steps: ['Thêm ảnh đúng nội dung cho đủ ít nhất 3 ảnh, đặt tên file mô tả và có alt.', 'Dùng thẻ <img> thật, không dùng ảnh nền CSS.'], verify: 'Quét lại: bài có từ 3 ảnh trong nội dung.' },
  breadcrumb_missing: { why: 'Bài viết không có breadcrumb (đường dẫn phân cấp), người đọc và Google khó biết bài thuộc mục nào.', steps: ['Thêm breadcrumb vào mẫu giao diện bài viết (Trang chủ › Chuyên mục › Bài). Sửa một lần là áp dụng cho cả web.', 'Thêm JSON-LD BreadcrumbList (plugin SEO có sẵn), kiểm bằng Rich Results Test.'], verify: 'Quét lại: bài viết có breadcrumb.' },
  url_format: { why: 'Địa chỉ trang nên toàn chữ thường không dấu, ngăn cách bằng một gạch ngang; chữ hoa, gạch dưới, dấu tiếng Việt hay gạch thừa làm địa chỉ khó đọc và dễ sai khi chia sẻ.', steps: ['Đặt địa chỉ mới (chữ thường không dấu, mỗi chỗ một gạch ngang, không kết thúc bằng gạch).', 'Chuyển hướng 301 từ địa chỉ cũ sang địa chỉ mới.', 'Cập nhật link nội bộ và sitemap. Đổi từng ít trang một để theo dõi ảnh hưởng.'], verify: 'Quét lại: địa chỉ mới đúng quy ước, địa chỉ cũ trả 301.' },
  no_internal_links: { why: 'Trang không có link nội bộ dạng thẻ <a href>. Google không đi theo được và người dùng không có đường đi tiếp.', steps: ['Dùng thẻ <a href="..."> thật cho menu và liên kết, không chỉ nút bấm bằng JavaScript.', 'Thêm link tới trang chủ, trang dịch vụ, chuyên mục và bài liên quan.'], verify: 'Quét lại: trang có link nội bộ.' },
  analytics_missing: { why: 'Không thấy mã đo GA4 hoặc Tag Manager, nên không có số liệu truy cập của web.', steps: ['Lấy mã đo GA4 (G-XXXX) hoặc mã Tag Manager (GTM-XXXX).', 'Gắn vào phần head của mọi trang (plugin, theme hoặc mã).', 'Mở web, kiểm bằng GA4 Realtime hoặc Tag Assistant.'], verify: 'Quét lại: thấy mã đo; GA4 Realtime ghi nhận lượt truy cập.' },
  robots_error: { why: 'Tệp /robots.txt lỗi máy chủ hoặc không tải được. Google tạm dừng đọc web khi robots.txt trả 5xx.', steps: ['Mở /robots.txt trong trình duyệt.', 'Sửa lỗi máy chủ hoặc tạo tệp robots.txt hợp lệ ở thư mục gốc.'], verify: 'Quét lại: /robots.txt trả 200.' },
  robots_invalid: { why: 'Tệp /robots.txt không hợp lệ (mã khác 200, trả về trang HTML, hoặc quá 500 KiB).', steps: ['Mở /robots.txt xem thực sự trả gì.', 'Đảm bảo là văn bản thuần, mã 200, dưới 500 KiB.'], verify: 'Quét lại: robots.txt hợp lệ.' },
  robots_no_sitemap: { why: 'robots.txt không khai báo sitemap hoặc khai báo sai, làm Google khó tìm danh sách trang.', steps: ['Thêm dòng Sitemap: https://tên-miền/sitemap.xml (địa chỉ đầy đủ).', 'Kiểm địa chỉ sitemap mở được và trả 200.'], verify: 'Quét lại: robots.txt có dòng Sitemap đúng.' },
  robots_blocks: { why: 'robots.txt chặn Googlebot đọc một số trang có trong sitemap. Trang bị chặn không được lập chỉ mục đúng.', steps: ['Xem các đường dẫn bị chặn ở thông báo lỗi.', 'Gỡ hoặc sửa rule Disallow nếu không chủ ý chặn.', 'Kiểm lại bằng công cụ kiểm tra robots.txt trong Search Console.'], verify: 'Quét lại: không còn trang trong sitemap bị chặn.' },
  bingbot_blocked: { why: 'robots.txt chặn Bingbot, web không xuất hiện trên Bing và Copilot.', steps: ['Gỡ rule chặn Bingbot nếu muốn xuất hiện trên Bing.'], verify: 'Quét lại: Bingbot không còn bị chặn.' },
  sitemap_wrong_host: { why: 'Sitemap hoặc robots.txt trỏ sang tên miền khác (thường do biến môi trường còn là localhost lúc build).', steps: ['Đặt đúng địa chỉ web trong cấu hình sinh sitemap và robots.txt.', 'Build và deploy lại.'], verify: 'Quét lại: mọi địa chỉ trong sitemap thuộc tên miền của web.' },
  ssl_invalid: { why: 'Chứng chỉ SSL có vấn đề, trình duyệt cảnh báo "không an toàn" và Google giảm tin cậy.', steps: ['Cấp lại hoặc gia hạn chứng chỉ cho cả bản www và không www.', 'Bật tự gia hạn.'], verify: 'Quét lại: chứng chỉ hợp lệ cho cả hai host.' },
  ssl_expiring: { why: 'Chứng chỉ SSL sắp hết hạn; hết hạn là trình duyệt chặn truy cập.', steps: ['Gia hạn chứng chỉ.', 'Kiểm tra cơ chế tự gia hạn trên máy chủ.'], verify: 'Quét lại: chứng chỉ còn hạn đủ dài.' },
  http_redirect: {
    why: 'Địa chỉ http không chuyển thẳng một bước 301/308 sang https. Có hai bản (http://tên-miền và http://www.tên-miền) cùng cần xử lý.',
    steps: ['Cấu hình máy chủ hoặc hosting để mọi địa chỉ http chuyển 301 một bước sang địa chỉ https chính (một bước, không qua nhiều lần chuyển).', 'Kiểm cả hai: http://tên-miền và http://www.tên-miền.', 'Kiểm bằng lệnh curl -I hoặc công cụ kiểm tra chuyển hướng.'],
    verify: 'Quét lại: cả hai địa chỉ http trả 301 hoặc 308 sang https chính ngay lần đầu.',
  },
  host_duplicate: { why: 'Cả www và không www cùng trả 200, tạo hai bản trùng nội dung của cả web.', steps: ['Chọn một dạng làm chính.', 'Chuyển hướng 301 dạng còn lại về dạng chính (cấu hình máy chủ hoặc hosting).', 'Đảm bảo canonical và sitemap dùng dạng chính.'], verify: 'Quét lại: dạng phụ trả 301 về dạng chính.' },
  soft_404: { why: 'Địa chỉ không tồn tại vẫn trả mã 200 thay vì 404, Google lập chỉ mục trang rỗng.', steps: ['Cấu hình để địa chỉ không có nội dung trả mã 404.', 'Kiểm bằng cách mở một địa chỉ bất kỳ không tồn tại.'], verify: 'Quét lại: địa chỉ không tồn tại trả 404.' },
  bot_redirect: { why: 'Web chuyển hướng riêng cho Googlebot hoặc người dùng đến từ Google: dấu hiệu bị chèn mã độc.', steps: ['Kiểm ngay cấu hình chuyển hướng ở máy chủ, .htaccess, plugin và mã theme.', 'Quét mã độc, đổi mật khẩu quản trị và FTP, cập nhật plugin.', 'Báo người phụ trách hạ tầng ngay.'], verify: 'Quét lại hết lỗi; Kiểm tra URL của Search Console thấy đúng trang.' },
  not_indexed: { why: 'Google chưa đưa trang vào chỉ mục nên trang không xuất hiện trên kết quả tìm kiếm.', steps: ['Đọc lý do Google đưa ra ở thông báo lỗi.', 'Mở Search Console → Kiểm tra URL để xem chi tiết.', 'Sửa nguyên nhân: "Trùng lặp" thì khai canonical; "Đã đọc nhưng chưa index" thì bổ sung nội dung riêng và thêm liên kết nội bộ tới trang.', 'Bấm Yêu cầu lập chỉ mục trong Search Console.'], verify: 'Google trả lời trang đã được index ở lần hỏi sau (mỗi trang hỏi lại khoảng 7 ngày một lần).' },
  google_canonical_diff: { why: 'Google coi một địa chỉ khác mới là bản chính, nên trang này có thể không lên kết quả.', steps: ['Mở cả hai địa chỉ và so nội dung.', 'Trùng thật: chuyển hướng 301 hoặc đổi canonical theo bản muốn giữ.', 'Khác nhau: làm nội dung khác biệt rõ; để canonical, liên kết nội bộ và sitemap cùng trỏ về một địa chỉ.'], verify: 'Google chọn đúng canonical web khai báo ở lần hỏi sau.' },
  keyword_cannibal: { why: 'Nhiều trang cùng hiện cho một từ khóa, chia nhau lượt hiển thị và click nên khó trang nào lên cao.', steps: ['Xem các trang và số của từng trang ở thông báo lỗi.', 'Chọn một trang chính cho từ khóa.', 'Trang còn lại: gộp vào trang chính (301), hoặc đổi tiêu đề và nội dung sang chủ đề khác rồi liên kết về trang chính.', 'Nếu từ khóa là tên thương hiệu thì nhiều trang cùng hiện là bình thường.'], verify: 'Sau các lần đồng bộ, trang đứng thứ hai còn dưới 20% lượt hiển thị của từ khóa (số gộp 28 ngày nên đổi chậm).' },
  speed_lcp: {
    why: 'Nội dung chính của trang (LCP) hiện chậm trên điện thoại. Google dùng chỉ số này để đánh giá trải nghiệm trang; người xem dễ bỏ đi. Đây là số đo thử từ máy chủ Google, không phải tốc độ người dùng ở Việt Nam.',
    steps: ['Xem các việc nên làm do Google gợi ý ở khối tốc độ của web.', 'Ảnh lớn đầu trang: nén, dùng WebP hoặc AVIF, đúng kích thước, không tải lười (lazy) ảnh này.',
      'Bớt CSS và script chặn hiển thị, bỏ plugin không dùng.', 'Bật bộ nhớ đệm hoặc CDN để máy chủ phản hồi nhanh hơn.'],
    verify: 'Hai lần đo cách nhau ít nhất 12 giờ đều từ 2,5 giây trở xuống; tiến độ cập nhật ở lượt quét kế tiếp.',
  },
  speed_cls: {
    why: 'Bố cục trang bị nhảy khi đang tải (CLS), người xem dễ bấm nhầm. Google dùng chỉ số này để đánh giá trải nghiệm trang. Đây là số đo thử.',
    steps: ['Khai báo width và height (hoặc aspect-ratio) cho ảnh, video, khung nhúng.', 'Chừa sẵn chỗ cho banner, quảng cáo, thanh thông báo; không chèn thêm nội dung lên phía trên phần đang xem.',
      'Font tải sau làm chữ co giãn: tải sớm font hoặc chọn font dự phòng cùng cỡ.'],
    verify: 'Hai lần đo cách nhau ít nhất 12 giờ đều từ 0,1 trở xuống; tiến độ cập nhật ở lượt quét kế tiếp.',
  },
  image_heavy: {
    why: 'Ảnh trên 100 KB làm trang tải chậm, nhất là trên mạng di động. Mốc 100 KB là thông lệ theo tài liệu kế hoạch, không phải quy định của Google.',
    steps: ['Xem tên và dung lượng ảnh ở thông báo lỗi.', 'Nén ảnh, đổi sang WebP hoặc AVIF, thu về đúng kích thước hiển thị.', 'Tải lên lại và thay ảnh trong trang.'],
    verify: 'Lần đo thành công sau đó không còn ảnh trên 100 KB; tiến độ cập nhật ở lượt quét kế tiếp.',
  },
  bot_content: { why:'Nội dung hiện cho Googlebot khác nội dung người dùng thấy: dấu hiệu web bị chèn mã.', steps: ['Mở trang bằng Kiểm tra URL trong Search Console và rà mã lạ.', 'Quét mã độc, làm sạch và đổi mật khẩu.', 'Báo người phụ trách hạ tầng ngay.'], verify: 'Quét lại hết lỗi.' },
}
