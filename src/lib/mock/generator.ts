// Sinh dữ liệu GSC/GA4/uptime mô phỏng, có seed cố định (ROADMAP mục 4).
import { ALL_HOSTNAMES, groupOf, type GroupSlug } from '../catalog'
import { addDays, eachDay, weekday } from '../dates'
import type { Ga4Day, GscDay, GscQueryRow, UptimeCheck } from '../types'
import { between, rnd } from './prng'

export const MOCK_DAYS = 180

/** Domain "chưa deploy": không có dữ liệu GSC/GA4 — để thử trạng thái Chưa deploy. */
export const NO_DATA_HOSTS = new Set([
  'bookingugc.com', 'chungchi.net', 'dichvuthue.net', 'trangsucvang.vn',
  'thiennguyen.com.vn', 'dangkydoanhnghiep.net', 'tranhchap.com.vn', 'bookingkol.net',
])

const GROUP_BASE: Record<GroupSlug, number> = {
  thue: 900, booking: 420, lifestyle: 650, suckhoe: 380, vieclam: 520, taichinh: 300,
}
const WEEKDAY_FACTOR = [0.82, 1.05, 1.1, 1.1, 1.08, 1.0, 0.86] // CN..T7

export interface DomainProfile {
  hostname: string
  hasData: boolean
  baseClicks: number
  trend: number      // +0.3 = tăng 30% sau 180 ngày
  ctr: number
  basePosition: number
}

export function profileOf(hostname: string): DomainProfile {
  const g = groupOf(hostname)?.slug ?? 'thue'
  return {
    hostname,
    // Chỉ domain trong danh mục gốc mới có số mô phỏng: domain Admin tự thêm không được gán số giả.
    hasData: !NO_DATA_HOSTS.has(hostname) && ALL_HOSTNAMES.includes(hostname),
    baseClicks: Math.round(GROUP_BASE[g] * between(hostname + '|base', 0.5, 1.7)),
    trend: between(hostname + '|trend', -0.15, 0.45),
    ctr: between(hostname + '|ctr', 0.02, 0.045),
    basePosition: between(hostname + '|pos', 6, 22),
  }
}

/** Kịch bản cố ý để các luật cảnh báo có thứ để bắt (cửa sổ = N ngày cuối của dữ liệu). */
export const SCENARIOS = {
  clickDrop: { hostname: 'suaembe.com', factor: 0.62, lastDays: 7 },        // giảm ~38% → critical
  positionDrop: { hostname: 'vieclamcongnhan.com', add: 2.4, lastDays: 7 }, // xấu hơn 2,4 bậc
  slow: { hostname: 'muabaohiem.net', ms: 760 },
  down: { hostname: 'truyenma.com.vn', status: 503 },
}

export function generateGscDaily(
  hostname: string, from: string, to: string, dataEnd: string,
): GscDay[] {
  const p = profileOf(hostname)
  if (!p.hasData) return []
  const out: GscDay[] = []
  const start = addDays(dataEnd, -(MOCK_DAYS - 1))
  for (const date of eachDay(from, to)) {
    if (date > dataEnd || date < start) continue
    const idx = eachDay(start, date).length - 1
    const season = WEEKDAY_FACTOR[weekday(date)]
    const noise = between(`${hostname}|${date}|n`, 0.88, 1.12)
    let clicks = p.baseClicks * (1 + (p.trend * idx) / MOCK_DAYS) * season * noise

    const sc = SCENARIOS.clickDrop
    const inLastDays = (n: number) => date > addDays(dataEnd, -n)
    if (hostname === sc.hostname && inLastDays(sc.lastDays)) clicks *= sc.factor

    const ctr = p.ctr * between(`${hostname}|${date}|c`, 0.92, 1.08)
    let position = p.basePosition + between(`${hostname}|${date}|p`, -0.6, 0.6)
    const sp = SCENARIOS.positionDrop
    if (hostname === sp.hostname && inLastDays(sp.lastDays)) position += sp.add

    const c = Math.max(0, Math.round(clicks))
    const impressions = Math.max(c, Math.round(c / ctr))
    out.push({
      hostname, date, clicks: c, impressions,
      ctr: impressions ? c / impressions : 0,
      position: Math.round(position * 100) / 100,
    })
  }
  return out
}

// ───────── Keyword ─────────
const HEADS: Record<GroupSlug, string[]> = {
  thue: ['tra cứu mã số thuế', 'nộp thuế online', 'đăng ký mã số thuế', 'khai thuế điện tử', 'thuế thu nhập cá nhân', 'hoàn thuế', 'quyết toán thuế', 'tra cứu nợ thuế'],
  booking: ['booking kol', 'thuê người mẫu', 'booking koc', 'báo giá kol', 'thuê người nổi tiếng', 'quảng cáo kol', 'booking ugc', 'agency kol'],
  lifestyle: ['truyện ma', 'xem tarot', 'phun xăm thẩm mỹ', 'quán bar', 'xem bói bài', 'truyện kinh dị', 'địa điểm vui chơi', 'giải trí đêm'],
  suckhoe: ['sữa cho bé', 'sữa công thức', 'tìm bác sĩ', 'bác sĩ nhi', 'sữa tăng cân', 'đặt lịch khám', 'dinh dưỡng trẻ em', 'phòng khám uy tín'],
  vieclam: ['việc làm công nhân', 'tuyển dụng lao động phổ thông', 'luyện thi toeic', 'tìm việc làm', 'học toeic online', 'đề thi toeic', 'việc làm khu công nghiệp', 'lương công nhân'],
  taichinh: ['mua bảo hiểm', 'bảo hiểm nhân thọ', 'bảo hiểm xe máy', 'trang sức vàng', 'giá vàng hôm nay', 'quyên góp từ thiện', 'bảo hiểm y tế', 'so sánh bảo hiểm'],
}
const MODS = ['', ' online', ' mới nhất', ' hà nội', ' tphcm', ' 2026', ' miễn phí', ' như thế nào']

export function keywordsOf(hostname: string, n = 60): string[] {
  const g = groupOf(hostname)?.slug ?? 'thue'
  const all: string[] = []
  for (const m of MODS) for (const h of HEADS[g]) all.push(h + m)
  // Xáo trộn xác định theo domain để mỗi domain có thứ tự phổ biến khác nhau
  return all
    .map(k => ({ k, r: rnd(hostname + '|kw|' + k) }))
    .sort((a, b) => a.r - b.r)
    .slice(0, n)
    .map(x => x.k)
}

export function generateQueries(
  hostname: string, from: string, to: string, dataEnd: string, perDay = 60,
): GscQueryRow[] {
  const days = generateGscDaily(hostname, from, to, dataEnd)
  if (!days.length) return []
  const kws = keywordsOf(hostname, perDay)
  const weights = kws.map((_, i) => 1 / Math.pow(i + 1, 0.9))
  const sumW = weights.reduce((a, b) => a + b, 0)
  const p = profileOf(hostname)
  const rows: GscQueryRow[] = []
  for (const d of days) {
    kws.forEach((query, i) => {
      const share = weights[i] / sumW
      const n = between(`${hostname}|${d.date}|${query}|q`, 0.7, 1.3)
      const clicks = Math.round(d.clicks * share * n)
      if (clicks <= 0 && i > 20) return
      const position = Math.max(1, Math.round((p.basePosition * 0.55 + i * 0.22 + between(`${hostname}|${d.date}|${query}|qp`, -0.8, 0.8)) * 100) / 100)
      const ctr = Math.max(0.004, Math.min(0.35, 0.32 / Math.pow(position, 0.95)))
      const impressions = Math.max(clicks, Math.round(clicks / ctr))
      rows.push({ hostname, date: d.date, query, clicks, impressions, ctr: impressions ? clicks / impressions : 0, position })
    })
  }
  return rows
}

// ───────── GA4 ─────────
/** Property GA4 mô phỏng: nhóm Booking dùng chung 1 property để thử mapping nhiều-một. */
export function mockPropertyOf(hostname: string): { propertyId: string; displayName: string } | null {
  if (NO_DATA_HOSTS.has(hostname) || !ALL_HOSTNAMES.includes(hostname)) return null
  const g = groupOf(hostname)?.slug
  if (g === 'booking') return { propertyId: '400000001', displayName: 'GA4 · Booking network' }
  return { propertyId: String(300000000 + (Math.floor(rnd(hostname + '|prop') * 9e6))), displayName: `GA4 · ${hostname}` }
}

export function generateGa4Daily(hostname: string, from: string, to: string, dataEnd: string): Ga4Day[] {
  return generateGscDaily(hostname, from, to, dataEnd).map(g => {
    const k = `${hostname}|${g.date}|ga4`
    const sessions = Math.round(g.clicks * between(k + 's', 1.2, 1.6))
    const totalUsers = Math.round(sessions * between(k + 'u', 0.72, 0.86))
    const newUsers = Math.round(totalUsers * between(k + 'n', 0.55, 0.75))
    const rate = between(k + 'e', 0.48, 0.68)
    return {
      hostname, date: g.date, sessions, totalUsers, newUsers,
      engagedSessions: Math.round(sessions * rate),
      engagementRate: Math.round(rate * 1e4) / 1e4,
      avgSessionDuration: Math.round(between(k + 'd', 55, 150) * 10) / 10,
    }
  })
}

// ───────── Uptime ─────────
/** 6 lần kiểm tra mỗi ngày trong `days` ngày gần nhất tính đến `now`. */
export function generateUptime(hostname: string, now: Date, days = 3): UptimeCheck[] {
  const p = profileOf(hostname)
  const out: UptimeCheck[] = []
  const total = days * 6
  for (let i = total - 1; i >= 0; i--) {
    const t = new Date(now.getTime() - i * 4 * 3600 * 1000)
    const key = `${hostname}|${t.toISOString().slice(0, 13)}|up`
    if (!p.hasData) {
      out.push({ hostname, checkedAt: t.toISOString(), statusCode: null, ok: false, responseMs: null })
      continue
    }
    if (hostname === SCENARIOS.down.hostname && i < 3) {
      out.push({ hostname, checkedAt: t.toISOString(), statusCode: SCENARIOS.down.status, ok: false, responseMs: Math.round(between(key, 900, 1500)) })
      continue
    }
    const base = hostname === SCENARIOS.slow.hostname ? SCENARIOS.slow.ms : between(hostname + '|ms', 160, 380)
    out.push({
      hostname, checkedAt: t.toISOString(), statusCode: 200, ok: true,
      responseMs: Math.round(base * between(key, 0.85, 1.2)),
    })
  }
  return out
}

export const MOCK_HOSTNAMES = ALL_HOSTNAMES
