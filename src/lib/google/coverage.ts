// Kiểm tra độ phủ: với từng domain, Google có trả số không, và nếu không thì vì sao (chỉ đọc).
import { addDays } from '../dates'
import { mapLimit } from '../jobs/pool'
import { ga4Daily, ga4Hostnames, gscQuery, type GoogleClient } from './api'

export const COVERAGE_DAYS = 28
const CONCURRENCY = 4

export type GscCoverage =
  | { status: 'ok'; days: number }
  | { status: 'empty' }
  | { status: 'no_access' }
  | { status: 'error'; detail: string }

export type Ga4Coverage =
  | { status: 'ok'; sessions: number }
  | { status: 'unmapped' }
  /** `hosts`: tên miền mà property đang ghi nhận lượt; rỗng là property không có lượt nào. */
  | { status: 'no_sessions'; hosts: string[] }
  | { status: 'error'; detail: string }

export interface CoverageTarget { hostname: string; gscSite: string | null; ga4Property: string | null }
export interface CoverageRow { hostname: string; gsc: GscCoverage; ga4: Ga4Coverage }

const detail = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 200)

async function checkGsc(c: GoogleClient, site: string | null, from: string, to: string): Promise<GscCoverage> {
  if (!site) return { status: 'no_access' }
  try {
    const rows = await gscQuery(c, site, from, to, ['date'])
    return rows.length ? { status: 'ok', days: rows.length } : { status: 'empty' }
  } catch (e) { return { status: 'error', detail: detail(e) } }
}

async function checkGa4(c: GoogleClient, property: string | null, hostname: string, from: string, to: string): Promise<Ga4Coverage> {
  if (!property) return { status: 'unmapped' }
  try {
    // Cùng bộ lọc tên miền với lúc đồng bộ.
    const rows = await ga4Daily(c, property, [hostname, `www.${hostname}`], from, to)
    const sessions = rows.reduce((s, r) => s + r.values[0], 0)
    if (sessions > 0) return { status: 'ok', sessions }
    return { status: 'no_sessions', hosts: await ga4Hostnames(c, property, from, to) }
  } catch (e) { return { status: 'error', detail: detail(e) } }
}

/** `end`: ngày cuối của khoảng kiểm tra. Lỗi của một domain không ảnh hưởng domain khác. */
export function checkCoverage(c: GoogleClient, targets: CoverageTarget[], end: string): Promise<CoverageRow[]> {
  const from = addDays(end, -(COVERAGE_DAYS - 1))
  return mapLimit(targets, CONCURRENCY, async t => {
    const [gsc, ga4] = await Promise.all([
      checkGsc(c, t.gscSite, from, end),
      checkGa4(c, t.ga4Property, t.hostname, from, end),
    ])
    return { hostname: t.hostname, gsc, ga4 }
  })
}
