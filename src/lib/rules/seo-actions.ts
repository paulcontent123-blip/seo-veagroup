// Gợi ý hành động SEO — luật lấy từ bản demo (SPEC 5.5).
import type { PeriodSummary } from '../types'

export type Priority = 'high' | 'medium'
/** `key` định danh loại gợi ý (lưu vào việc để biết việc sinh từ luật nào). */
export type SeoActionKey = 'low_ctr_high_impr' | 'page_two' | 'low_ctr' | 'deep_position' | 'low_clicks'
export interface SeoAction { hostname: string; key: SeoActionKey; priority: Priority; task: string }
export const SEO_ACTION_KEYS: SeoActionKey[] = ['low_ctr_high_impr', 'page_two', 'low_ctr', 'deep_position', 'low_clicks']

const short = (n: number) => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : String(Math.round(n)))

export function buildSeoActions(hostname: string, s: PeriodSummary): SeoAction[] {
  if (!s.impressions) return []
  const a: SeoAction[] = []
  const ctrPct = s.ctr * 100
  if (s.impressions > 1000 && ctrPct < 2)
    a.push({ hostname, key: 'low_ctr_high_impr', priority: 'high', task: `Tối ưu title/description để tăng CTR (hiện ${ctrPct.toFixed(1)}%, impressions ${short(s.impressions)})` })
  if (s.position >= 11 && s.position <= 20)
    a.push({ hostname, key: 'page_two', priority: 'medium', task: `Đẩy lên trang 1: vị trí hiện tại ${s.position.toFixed(1)} (khoảng 11–20 tăng nhanh nhất)` })
  if (ctrPct < 1.5)
    a.push({ hostname, key: 'low_ctr', priority: 'medium', task: `Viết lại title tag: CTR thấp ${ctrPct.toFixed(1)}%` })
  if (s.position > 20)
    a.push({ hostname, key: 'deep_position', priority: 'high', task: `Cải thiện nội dung và backlink: vị trí ${s.position.toFixed(1)} (trang ${Math.ceil(s.position / 10)})` })
  if (s.impressions > 500 && s.clicks < 10)
    a.push({ hostname, key: 'low_clicks', priority: 'high', task: `Clicks cực thấp (${Math.round(s.clicks)}) dù có ${short(s.impressions)} impressions: kiểm tra snippet` })
  return a
}
