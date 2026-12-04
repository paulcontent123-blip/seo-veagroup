// Danh mục domain gốc. Dùng cho seed.sql và MemoryRepo (chế độ dev không cần DB).
// Nguồn thật là bảng `domains` / `domain_groups` trong Supabase.

export type GroupSlug = 'thue' | 'booking' | 'lifestyle' | 'suckhoe' | 'vieclam' | 'taichinh'

export const GROUPS: { slug: GroupSlug; name: string; domains: string[] }[] = [
  { slug: 'thue', name: 'Thuế / Pháp lý', domains: ['nothue.com','tracuunothue.com','danhbaluatsu.asia','tranhchap.com.vn','dangkygiayphep.vn','dangkygiayphep.com.vn','dangkydoanhnghiep.net','dichvuthue.net','chungchi.net'] },
  { slug: 'booking', name: 'Booking / KOL / KOC', domains: ['bookingkols.com.vn','bookingkoc.com.vn','bookingkoc.vn','bookingkol.net','bookingugc.com','bookingmodel.com'] },
  { slug: 'lifestyle', name: 'Lifestyle / Giải trí', domains: ['nightlife.com.vn','truyenma.com.vn','xemtarot.com.vn','phunxam.com.vn'] },
  { slug: 'suckhoe', name: 'Sức khỏe / Y tế', domains: ['suaembe.com','suacongthuc.com','danhbabacsi.com.vn'] },
  { slug: 'vieclam', name: 'Việc làm / Học tập', domains: ['vieclamcongnhan.com','hoctoeic.com.vn'] },
  { slug: 'taichinh', name: 'Bảo hiểm / Tài chính', domains: ['muabaohiem.net','thiennguyen.com.vn','trangsucvang.vn'] },
]

export const DISPLAY_NAMES: Record<string, string> = {
  'nothue.com':'Nộp Thuế Online','tracuunothue.com':'Tra Cứu Nộp Thuế','suaembe.com':'Sữa Em Bé',
  'suacongthuc.com':'Sữa Công Thức','bookingmodel.com':'Booking Model','bookingkols.com.vn':'Booking KOLs',
  'bookingkoc.com.vn':'Booking KOC (.com.vn)','danhbabacsi.com.vn':'Danh Bạ Bác Sĩ','danhbaluatsu.asia':'Danh Bạ Luật Sư',
  'nightlife.com.vn':'Nightlife VN','truyenma.com.vn':'Truyện Ma VN','xemtarot.com.vn':'Xem Tarot',
  'phunxam.com.vn':'Phun Xăm','trangsucvang.vn':'Trang Sức Vàng','vieclamcongnhan.com':'Việc Làm Công Nhân',
  'hoctoeic.com.vn':'Học TOEIC','muabaohiem.net':'Mua Bảo Hiểm','thiennguyen.com.vn':'Thiên Nguyên',
  'bookingugc.com':'Booking UGC','bookingkoc.vn':'Booking KOC (.vn)','bookingkol.net':'Booking KOL',
  'tranhchap.com.vn':'Tranh Chấp Pháp Lý','dangkygiayphep.vn':'Đăng Ký Giấy Phép (.vn)',
  'dangkygiayphep.com.vn':'Đăng Ký Giấy Phép (.com.vn)','dangkydoanhnghiep.net':'Đăng Ký Doanh Nghiệp',
  'dichvuthue.net':'Dịch Vụ Thuế','chungchi.net':'Chứng Chỉ',
}

export const ALL_HOSTNAMES = GROUPS.flatMap(g => g.domains)

export function groupOf(hostname: string) {
  return GROUPS.find(g => g.domains.includes(hostname))
}
