// Site mẫu: nội dung hư cấu, cố ý có vài lỗi SEO để minh họa quét → sửa → quét lại.
export interface DemoPage {
  slug: string
  nav: string
  title: string
  description: string | null
  h1: string | null
  body: string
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
]

export const demoPath = (slug: string) => (slug ? `/demo-site/${slug}` : '/demo-site')
