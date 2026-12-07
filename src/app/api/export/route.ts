// Xuất báo cáo Excel / CSV / JSON (UC-19). Đọc bằng phiên người dùng nên RLS có hiệu lực; middleware đã chặn khách.
import ExcelJS from 'exceljs'
import { addDays } from '@/lib/dates'
import { parsePeriod } from '@/lib/period'
import { getRepo } from '@/lib/repo'
import { toCsv } from '@/lib/settings/csv'
import { supabaseConfigured } from '@/lib/supabase/server'
import { getSessionProfile } from '@/lib/users/session'
import { loadDomainRows } from '@/lib/views'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d
const TYPES = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv; charset=utf-8',
  json: 'application/json; charset=utf-8',
} as const

export async function GET(request: Request) {
  if (supabaseConfigured()) {
    const me = await getSessionProfile()
    if (!me || me.status !== 'active') return new Response('Unauthorized', { status: 401 })
  }
  const q = new URL(request.url).searchParams
  const f = q.get('format')
  const format = f === 'json' || f === 'xlsx' ? f : 'csv'
  const days = [28, 90, 180].includes(Number(q.get('range'))) ? Number(q.get('range')) : 28
  const host = q.get('host') ?? ''

  const repo = await getRepo()
  const end = repo.dataEnd()
  const period = parsePeriod({ range: String(days) }, end)
  const source = (await repo.sourceKind()) === 'mock' ? 'mô phỏng' : 'thật'

  let name: string
  let header: string[]
  let rows: (string | number)[][]
  if (host) {
    const domain = (await repo.listDomains()).find(d => d.hostname === host)
    if (!domain) return new Response('Không tìm thấy domain', { status: 404 })
    const from = addDays(end, -(days - 1))
    const [gsc, ga4] = await Promise.all([repo.gscDaily(from, end, domain.hostname), repo.ga4Daily(from, end, domain.hostname)])
    const sessions = new Map(ga4.map(r => [r.date, r.sessions]))
    name = `vea-seo-${domain.hostname}-${end}`
    header = ['Ngày', 'Clicks', 'Impressions', 'CTR', 'Vị trí', 'Sessions', 'Nguồn số liệu']
    rows = gsc.map(r => [r.date, r.clicks, r.impressions, round(r.ctr, 4), round(r.position, 2), sessions.get(r.date) ?? '', source])
  } else {
    const [all, ga4] = await Promise.all([loadDomainRows(repo, period), repo.ga4Daily(period.from, period.to)])
    const sessions = new Map<string, number>()
    for (const r of ga4) sessions.set(r.hostname, (sessions.get(r.hostname) ?? 0) + r.sessions)
    name = `vea-seo-tong-quan-${end}`
    header = ['Website', 'Tên', 'Nhóm', 'Clicks', 'Clicks kỳ trước', 'Impressions', 'CTR', 'Vị trí', 'Sessions', 'Trạng thái', 'Nguồn số liệu']
    rows = all.map(r => [
      r.domain.hostname, r.domain.displayName, r.domain.groupName,
      r.hasData ? r.cur.clicks : '', r.hasData ? r.prev.clicks : '', r.hasData ? r.cur.impressions : '',
      r.hasData ? round(r.cur.ctr, 4) : '', r.hasData ? round(r.cur.position, 2) : '', sessions.get(r.domain.hostname) ?? '',
      r.unreachable ? 'Không truy cập được' : r.deployed ? 'Đã deploy' : 'Chưa deploy', r.hasData ? source : '',
    ])
  }

  let body: BodyInit
  if (format === 'xlsx') {
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet('Báo cáo', { views: [{ state: 'frozen', ySplit: 3 }] })
    ws.addRow([`VEA SEO · ${host || 'Tổng quan'} · từ ${period.from} đến ${period.to}`]).font = { bold: true, size: 13 }
    ws.addRow([source === 'mô phỏng' ? 'LƯU Ý: số clicks, impressions, CTR, vị trí, sessions là SỐ MÔ PHỎNG, không phải số thật.' : 'Số liệu thật từ Search Console và GA4.'])
      .font = { italic: true, color: { argb: source === 'mô phỏng' ? 'FFD97706' : 'FF059669' } }
    ws.addRow(header).eachCell(c => {
      c.font = { bold: true }
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EBF2' } }
    })
    // Chuỗi được ghi dưới dạng chữ, không bị Excel hiểu thành công thức.
    for (const r of rows) ws.addRow(r.map(v => (v === '' ? null : v)))
    header.forEach((h, i) => {
      const col = ws.getColumn(i + 1)
      col.width = Math.min(34, Math.max(h.length, ...rows.map(r => String(r[i]).length)) + 3)
      if (h === 'CTR') col.numFmt = '0.00%'
      else if (['Clicks', 'Clicks kỳ trước', 'Impressions', 'Sessions'].includes(h)) col.numFmt = '#,##0'
    })
    ws.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3, column: header.length } }
    body = new Uint8Array(await wb.xlsx.writeBuffer())
  } else if (format === 'json') {
    body = JSON.stringify({ tu_ngay: period.from, den_ngay: period.to, nguon_so_lieu: source, du_lieu: rows.map(r => Object.fromEntries(header.map((h, i) => [h, r[i]]))) }, null, 2)
  } else {
    body = toCsv(header, rows)
  }

  return new Response(body, {
    headers: {
      'content-type': TYPES[format],
      'content-disposition': `attachment; filename="${name.replace(/[^a-z0-9.-]/gi, '_')}.${format}"`,
      'cache-control': 'no-store',
    },
  })
}
