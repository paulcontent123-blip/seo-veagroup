// Site mẫu: nội dung hư cấu, cố ý có vài lỗi SEO để minh họa quét → sửa → quét lại.
export interface DemoPage {
  slug: string
  nav: string
  title: string
  description: string | null
  h1: string | null
  body: string
  /** Các lỗi index cố ý, để tập sửa. */
  robots?: 'noindex' | 'nosnippet'
  canonical?: string
  noShare?: boolean
}

export const DEMO_PAGES: DemoPage[] = [
  {
    slug: '', nav: 'Trang chủ', title: 'Cửa hàng mẫu', h1: 'Cửa hàng mẫu của VEA',
    description: 'Đây là website mẫu dùng để minh họa công cụ tối ưu SEO nội bộ của VEA Group.',
    body: 'Website mẫu này không bán sản phẩm thật. Nó tồn tại để thử luồng quét lỗi, sửa tiêu đề và mô tả, rồi quét lại.',
  },
  {
    slug: 'san-pham', nav: 'Sản phẩm',
    title: 'Sản phẩm sản phẩm giá rẻ chất lượng cao mua ngay hôm nay kẻo lỡ ưu đãi lớn nhất trong năm cho mọi khách hàng',
    h1: 'Danh sách sản phẩm mẫu', description: 'Sản phẩm.',
    body: 'Trang liệt kê các sản phẩm hư cấu, dùng để minh họa lỗi tiêu đề quá dài và mô tả quá ngắn.',
  },
  {
    slug: 'bang-gia', nav: 'Bảng giá', title: 'Cửa hàng mẫu', h1: 'Bảng giá dịch vụ mẫu', description: null,
    body: 'Bảng giá hư cấu cho các gói dịch vụ mẫu, trang này cố ý thiếu mô tả và trùng tiêu đề với trang chủ.',
  },
  {
    slug: 'lien-he', nav: 'Liên hệ', title: 'Liên hệ với cửa hàng mẫu', h1: null,
    description: 'Thông tin liên hệ của cửa hàng mẫu, dùng để minh họa lỗi thiếu thẻ H1 trên trang.',
    body: 'Địa chỉ và số điện thoại trên trang này đều là hư cấu, chỉ dùng để minh họa.',
  },
  // ── Mỗi trang dưới đây cố ý mang đúng một lỗi index.
  {
    slug: 'khuyen-mai', nav: 'Khuyến mãi', title: 'Chương trình khuyến mãi mẫu', h1: 'Khuyến mãi mẫu',
    description: 'Trang khuyến mãi hư cấu, cố ý đặt noindex để thử việc mở lại cho Google lập chỉ mục.',
    body: 'Trang này đang bị noindex nên Google sẽ không hiện nó.', robots: 'noindex',
  },
  {
    slug: 'tin-tuc', nav: 'Tin tức', title: 'Tin tức của cửa hàng mẫu', h1: 'Tin tức mẫu',
    description: 'Trang tin hư cấu, cố ý chặn đoạn trích để thử việc bỏ chặn từ dashboard.',
    body: 'Trang này không cho Google hiện đoạn trích.', robots: 'nosnippet',
  },
  {
    slug: 'doi-tac', nav: 'Đối tác', title: 'Đối tác của cửa hàng mẫu', h1: 'Đối tác mẫu',
    description: 'Trang đối tác hư cấu, cố ý để canonical trỏ sang một tên miền khác để thử sửa.',
    body: 'Canonical của trang này trỏ sang example.com.', canonical: 'https://example.com/doi-tac',
  },
  {
    slug: 'dich-vu', nav: 'Dịch vụ', title: 'Dịch vụ của cửa hàng mẫu', h1: 'Dịch vụ mẫu',
    description: 'Trang dịch vụ hư cấu, cố ý để canonical trỏ sang trang sản phẩm để thử sửa.',
    body: 'Canonical của trang này trỏ sang trang Sản phẩm.', canonical: '/demo-site/san-pham',
  },
  {
    slug: 'huong-dan', nav: 'Hướng dẫn', title: 'Hướng dẫn mua hàng mẫu', h1: 'Hướng dẫn mua hàng',
    description: 'Trang hướng dẫn hư cấu, cố ý không khai báo canonical để thử thêm từ dashboard.',
    body: 'Trang này không có thẻ canonical.', canonical: 'none',
  },
  {
    slug: 'gioi-thieu', nav: 'Giới thiệu', title: 'Giới thiệu cửa hàng mẫu', h1: 'Giới thiệu',
    description: 'Trang giới thiệu hư cấu, cố ý thiếu thẻ chia sẻ mạng xã hội để thử thêm từ dashboard.',
    body: 'Trang này không có og:title và og:image.', noShare: true,
  },
]

export const demoPath = (slug: string) => (slug ? `/demo-site/${slug}` : '/demo-site')

/** Thẻ head của một trang mẫu: nội dung của trang, kèm bản sửa đang áp dụng từ dashboard (`over`). */
export function demoMetadata(page: DemoPage, base: string, over: { title?: string; description?: string; canonical?: string; robots?: string; share?: string } = {}) {
  const self = `${base}${demoPath(page.slug)}`
  const title = over.title ?? page.title
  // Canonical: mặc định trỏ về chính trang; 'none' là cố ý không khai báo.
  const canonical = over.canonical === 'self' ? self
    : page.canonical === 'none' ? null : page.canonical ? new URL(page.canonical, base).href : self
  const blocked = over.robots === 'index' ? undefined : page.robots
  return {
    title,
    description: over.description ?? page.description,   // null: gỡ mô tả kế thừa từ ứng dụng
    robots: blocked === 'noindex' ? { index: false, follow: true }
      : { index: true, follow: true, ...(blocked === 'nosnippet' ? { nosnippet: true } : {}) },
    ...(canonical ? { alternates: { canonical } } : {}),
    ...(page.noShare && over.share !== 'auto' ? {} : { openGraph: { title, images: [`${base}/favicon.ico`] } }),
  }
}
