// Màu của ba cách sửa, dùng chung ở bảng lỗi, trang chi tiết và thẻ tiến độ.
// Cố ý khác màu mức độ (High đỏ, Medium cam) để không nhầm: Cách 1 xanh lá, Cách 2 xanh dương, Cách 3 tím.
// Màu lấy từ biến --ok, --way2, --way3 trong globals.css nên đổi theo giao diện sáng và tối.
import { isFixableSite } from '@/lib/seo/fixes'
import { FIX_WAY_HELP, FIX_WAY_SHORT, type FixWay } from '@/lib/seo/tracking'

/** Web chưa cài gói nhận sửa đổi thì việc của Cách 1, 2 đang phải làm tay. Số cách vẫn giữ để biết loại lỗi. */
export const isByHand = (site: string, way: FixWay) => way !== 3 && !isFixableSite(site)
export const BY_HAND = 'đang phải làm tay'
export const wayName = (site: string, way: FixWay) => (isByHand(site, way) ? BY_HAND : FIX_WAY_SHORT[way])
export const wayHelp = (site: string, way: FixWay) => (isByHand(site, way) ? 'Web chưa cài gói nhận sửa đổi nên hiện phải làm tay.' : FIX_WAY_HELP[way])

export const WAY_CHIP: Record<FixWay, string> = {
  1: 'bg-way1/15 text-way1',
  2: 'bg-way2/15 text-way2',
  3: 'bg-way3/15 text-way3',
}

/** Viền trái của thẻ Cách ở khối tiến độ. */
export const WAY_BAR: Record<FixWay, string> = {
  1: 'border-l-way1',
  2: 'border-l-way2',
  3: 'border-l-way3',
}
