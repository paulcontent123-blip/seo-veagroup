// Hướng dẫn người làm khi web thiếu số GA4, Search Console (W-25). Hàm thuần, chỉ soạn chữ.
// Tên nút, mục trong các bước phải khớp trang Settings (phần Google và GA4).
import type { Connection } from '../views'

export type DataGuideKey = 'gsc_access' | 'gsc_empty' | 'ga4'

export interface DataGuide {
  key: DataGuideKey
  title: string
  what: string
  impact: string
  who: string
  steps: string[]
  check: string
}

/**
 * Chọn hướng dẫn theo tình trạng. `connection` lấy từ connectionOf, `noAccess` từ noGscAccess.
 * Web đang có số Search Console thì quyền đang chạy, không báo thiếu quyền dù property chưa được ghi lại.
 */
export function pickDataGuides(connection: Connection, noAccess: boolean): DataGuideKey[] {
  const keys: DataGuideKey[] = []
  if (connection === 'ga4' || connection === 'none') keys.push(noAccess ? 'gsc_access' : 'gsc_empty')
  if (connection === 'gsc' || connection === 'none') keys.push('ga4')
  return keys
}

export interface DataGuideContext {
  site: string
  isAdmin: boolean
  /** Email service account; chỉ dùng cho Admin. null: chưa lưu khóa hoặc không đọc được. */
  serviceEmail: string | null
}

const GSC_IMPACT = 'Dashboard không có Clicks, Impressions, CTR, vị trí trung bình và từ khóa của web này. Cảnh báo giảm clicks, tụt vị trí cũng không chạy được.'
const DASH_ADMIN = 'quản trị viên dashboard'

export function dataGuides(keys: DataGuideKey[], { site, isAdmin, serviceEmail }: DataGuideContext): DataGuide[] {
  const account = !isAdmin ? 'địa chỉ service account (xin quản trị viên dashboard)'
    : serviceEmail ? `địa chỉ service account ${serviceEmail}`
    : 'địa chỉ service account (xem ở Settings, khối "API Keys - Kết nối dữ liệu thật"; nếu ghi "Chưa kết nối" thì dán file khóa .json vào đó rồi bấm "Kết nối →")'
  const checkButton = `Quản trị viên dashboard vào Settings, khối "API Keys - Kết nối dữ liệu thật", bấm "Kiểm tra kết nối" và xem dòng ${site}`
  const sync = 'Quản trị viên dashboard bấm "↻ Sync" ở thanh trên cùng (hoặc chờ lịch đồng bộ hằng ngày).'
  const done = (column: string) => `Trong bảng "Kiểm tra kết nối", cột ${column} của ${site} ghi "Có số". Sau khi đồng bộ, khối này tự biến mất khi đã đủ số. Nếu Settings còn ghi "Số mô phỏng" thì số thật chưa được lấy, hãy báo quản trị viên.`

  const all: Record<DataGuideKey, Omit<DataGuide, 'key'>> = {
    gsc_access: {
      title: 'Chưa có quyền Search Console',
      what: `Dashboard chưa được phép đọc số Search Console của ${site}.`,
      impact: GSC_IMPACT,
      who: `Người quản lý Search Console của web (chủ sở hữu), cùng ${DASH_ADMIN}.`,
      steps: [
        `Mở Google Search Console và chọn web ${site}. Chưa có web này thì thêm vào và xác minh quyền sở hữu trước.`,
        `Vào Cài đặt → Người dùng và quyền → Thêm người dùng, nhập ${account}, chọn quyền "Bị hạn chế".`,
        `${checkButton}.`,
        sync,
      ],
      check: done('Search Console'),
    },
    gsc_empty: {
      title: 'Không có số Search Console trong 28 ngày',
      what: `Dashboard không có số Search Console nào của ${site} trong 28 ngày gần nhất.`,
      impact: GSC_IMPACT,
      who: `${DASH_ADMIN[0].toUpperCase()}${DASH_ADMIN.slice(1)} kiểm tra trước; nếu thiếu quyền thì người quản lý Search Console của web.`,
      steps: [
        `${checkButton}, cột Search Console.`,
        `Nếu ghi "Chưa cấp quyền": trong Google Search Console, chọn web ${site}, vào Cài đặt → Người dùng và quyền → Thêm người dùng, nhập ${account}, chọn quyền "Bị hạn chế".`,
        'Nếu ghi "Đọc được, 28 ngày chưa có lượt nào": quyền đã đúng. Kiểm tra web đã chạy thật và được Google lập chỉ mục chưa. Web mới cần chờ Google ghi nhận.',
        'Nếu ghi "Lỗi: …": gửi nguyên dòng lỗi cho người phụ trách kỹ thuật.',
        sync,
      ],
      check: done('Search Console'),
    },
    ga4: {
      title: 'Không có số GA4 trong 28 ngày',
      what: `Dashboard không có số Google Analytics 4 (GA4) nào của ${site} trong 28 ngày gần nhất.`,
      impact: 'Dashboard không có Sessions, người dùng và các số về hành vi người xem của web này.',
      who: `${DASH_ADMIN[0].toUpperCase()}${DASH_ADMIN.slice(1)}, người quản lý Google Analytics của web; người làm web nếu web thiếu mã đo.`,
      steps: [
        `Trong Google Analytics, mở property của ${site} (chưa có thì tạo), vào Quản trị → Quản lý quyền truy cập vào property, thêm ${account} với vai trò "Người xem".`,
        `Quản trị viên dashboard vào Settings, mục "GA4 Property → Domains". Chọn "Auto-detect" rồi bấm "Lấy danh sách Properties"; hoặc chọn "Thêm từng cái", nhập Property ID, đánh dấu ${site} và bấm "Lưu Property".`,
        `${checkButton}, cột GA4.`,
        'Nếu ghi "Property không có sessions cho tên miền này": đang gán nhầm property, sửa lại Property ID.',
        'Nếu ghi "Property 28 ngày không có lượt nào": nhờ người làm web kiểm tra mã đo GA4 đã gắn trên web và web đã chạy thật.',
        sync,
      ],
      check: done('GA4'),
    },
  }
  return keys.map(key => ({ key, ...all[key] }))
}
