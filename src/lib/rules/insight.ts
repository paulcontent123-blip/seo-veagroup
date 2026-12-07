// AI Insight cho trang chi tiết domain: tóm tắt + các điểm đáng chú ý, sinh theo quy tắc từ số liệu
// của chính domain. Không dùng số thị trường viết cứng. Có thể thay phần sinh bằng LLM sau (cùng kiểu trả về).
import { fmtNum } from '../format'
import { pctChange, type QueryAgg } from '../aggregate'
import type { AlertRow, PeriodSummary } from '../types'
import { buildSeoActions } from './seo-actions'

export type InsightKind = 'warning' | 'opportunity' | 'tip' | 'info'
export interface InsightItem { kind: InsightKind; text: string }
export interface Insight { summary: string[]; items: InsightItem[] }

export interface InsightInput {
  hostname: string
  name: string
  groupSlug: string
  cur: PeriodSummary
  prev: PeriodSummary
  queries: QueryAgg[]      // đã gộp theo kỳ, sắp theo clicks giảm dần
  alerts: AlertRow[]
}

const MIN_IMPR = 300       // dưới mức này, số liệu từ khóa quá ít để kết luận
const MIN_CLICKS = 100     // tổng clicks từ khóa tối thiểu để nói về mức tập trung
const MAX_ITEMS = 6

/** Mô tả các điều kiện trong buildInsight, hiển thị ở tab "Bộ quy tắc". Sửa luật thì sửa cả đây. */
export const INSIGHT_RULES: { name: string; condition: string; tag: string }[] = [
  { name: 'Phụ thuộc một từ khóa', condition: `Một từ khóa chiếm trên 30% clicks (tổng từ ${MIN_CLICKS} clicks, từ khóa đó từ ${MIN_IMPR} lượt hiển thị)`, tag: 'Cảnh báo' },
  { name: 'Sắp vào top 3', condition: `Từ khóa hạng 4–10, từ ${MIN_IMPR} lượt hiển thị`, tag: 'Cơ hội' },
  { name: 'Đẩy lên trang 1', condition: `Từ khóa hạng 11–20, từ ${MIN_IMPR} lượt hiển thị`, tag: 'Cơ hội' },
  { name: 'CTR thấp so với vị trí', condition: `Từ khóa top 10, từ ${MIN_IMPR} lượt hiển thị, CTR dưới một nửa mức thường thấy ở vị trí đó (ước lượng)`, tag: 'Gợi ý' },
  { name: 'CTR của cả website thấp', condition: 'Trên 1.000 lượt hiển thị và CTR dưới 2%; hoặc CTR dưới 1,5%', tag: 'Gợi ý' },
  { name: 'Thứ hạng của cả website', condition: 'Vị trí trung bình 11–20: đẩy lên trang 1; trên 20: cải thiện nội dung và liên kết', tag: 'Gợi ý' },
  { name: 'Nhiều hiển thị, gần như không ai bấm', condition: 'Trên 500 lượt hiển thị nhưng dưới 10 clicks', tag: 'Gợi ý' },
]
const abs = (n: number) => Math.abs(n).toFixed(1).replace('.', ',') + '%'
const pos = (n: number) => n.toFixed(1).replace('.', ',')
const expectedCtr = (p: number) => 0.32 / Math.pow(Math.max(p, 1), 0.95) // đường cong CTR theo vị trí (xấp xỉ)

/** Gợi ý theo ngành khi chưa có dữ liệu: việc nên làm, không nêu số liệu thị trường. */
const GROUP_TIPS: Record<string, string[]> = {
  thue: ['Tạo trang hướng dẫn từng thủ tục (mã số thuế, khai thuế, hoàn thuế) với đúng cụm từ người dùng tìm kiếm.', 'Cập nhật định kỳ nội dung theo thay đổi quy định để giữ độ tin cậy.'],
  booking: ['Làm trang landing riêng cho từng nền tảng (TikTok, Facebook, Instagram) kèm bảng giá và case study.', 'Thêm danh sách KOL/KOC có thể lọc, mỗi hồ sơ là một trang để lấy từ khóa dài.'],
  lifestyle: ['Tổ chức nội dung theo chuyên mục rõ ràng và liên kết nội bộ giữa các bài cùng chủ đề.', 'Tối ưu tốc độ tải trang cho thiết bị di động vì phần lớn người dùng truy cập bằng điện thoại.'],
  suckhoe: ['Hiển thị thông tin tác giả và người kiểm duyệt chuyên môn cho nội dung sức khỏe (E-E-A-T).', 'Dẫn nguồn tham khảo ở cuối bài để tăng độ tin cậy.'],
  vieclam: ['Dùng dữ liệu có cấu trúc JobPosting cho tin tuyển dụng để đủ điều kiện hiển thị rich result.', 'Làm trang theo khu vực và ngành nghề để bắt từ khóa dài.'],
  taichinh: ['Thêm trang so sánh sản phẩm với bảng rõ ràng, cập nhật ngày chỉnh sửa gần nhất.', 'Bổ sung câu hỏi thường gặp bằng schema FAQ.'],
}

export function buildInsight(i: InsightInput): Insight {
  const { cur, prev } = i

  // ── Chưa có dữ liệu
  if (!cur.days) {
    return {
      summary: [`${i.name} chưa có dữ liệu Search Console trong kỳ này.`],
      items: [
        { kind: 'info', text: 'Kiểm tra site đã được xác minh trong Search Console và đã cấp quyền Viewer cho tài khoản đồng bộ chưa.' },
        ...(GROUP_TIPS[i.groupSlug] ?? []).map(text => ({ kind: 'tip' as const, text })),
      ],
    }
  }

  // ── Tóm tắt
  const dc = pctChange(cur.clicks, prev.clicks)
  const trend = dc === null ? 'chưa có kỳ trước để so sánh'
    : dc > 5 ? `tăng ${abs(dc)} so với kỳ trước`
    : dc < -5 ? `giảm ${abs(dc)} so với kỳ trước`
    : 'gần như đi ngang so với kỳ trước'
  const summary = [`${i.name} nhận ${fmtNum(cur.clicks)} clicks trên ${fmtNum(cur.impressions)} lượt hiển thị, ${trend}.`]
  const place = cur.position > 20 ? 'ngoài trang 2' : cur.position >= 11 ? 'trang 2' : 'trang 1'
  summary.push(`Vị trí trung bình ${pos(cur.position)} (${place}).`)

  // ── Các điểm đáng chú ý (xếp theo mức khẩn)
  const items: InsightItem[] = []

  for (const a of i.alerts.filter(a => a.status !== 'resolved')) {
    items.push({ kind: 'warning', text: a.message })
  }

  const totalQClicks = i.queries.reduce((s, q) => s + q.clicks, 0)
  const top = i.queries[0]
  if (top && totalQClicks >= MIN_CLICKS && top.impressions >= MIN_IMPR && top.clicks / totalQClicks > 0.3) {
    items.push({ kind: 'warning', text: `“${top.query}” chiếm ${abs((top.clicks / totalQClicks) * 100)} clicks từ khóa: traffic phụ thuộc nhiều vào một từ khóa, nên mở rộng sang các từ khóa liên quan.` })
  }

  const sizable = i.queries.filter(q => q.impressions >= MIN_IMPR)
  const nearTop = sizable.filter(q => q.position > 3 && q.position <= 10).sort((a, b) => b.impressions - a.impressions)[0]
  if (nearTop) {
    items.push({ kind: 'opportunity', text: `“${nearTop.query}” đứng vị trí ${pos(nearTop.position)} với ${fmtNum(nearTop.impressions)} lượt hiển thị: tối ưu để vào top 3 sẽ tăng clicks đáng kể.` })
  }
  const page2 = sizable.filter(q => q.position >= 11 && q.position <= 20).sort((a, b) => b.impressions - a.impressions)[0]
  if (page2) {
    items.push({ kind: 'opportunity', text: `“${page2.query}” ở vị trí ${pos(page2.position)} (trang 2) với ${fmtNum(page2.impressions)} lượt hiển thị: bổ sung nội dung để đẩy lên trang 1.` })
  }
  const lowCtr = sizable.filter(q => q.position <= 10 && q.ctr < expectedCtr(q.position) * 0.5).sort((a, b) => b.impressions - a.impressions)[0]
  if (lowCtr) {
    items.push({ kind: 'tip', text: `“${lowCtr.query}” có CTR thấp so với vị trí ${pos(lowCtr.position)}: viết lại title và description cho hấp dẫn hơn.` })
  }

  // Luật cấp domain (đã có sẵn) — bỏ cái trùng ý với các mục trên
  for (const a of buildSeoActions(i.hostname, cur)) {
    if (/CTR|title/i.test(a.task) && lowCtr) continue
    items.push({ kind: 'tip', text: a.task })
  }

  return { summary, items: items.slice(0, MAX_ITEMS) }
}
