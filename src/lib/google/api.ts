// Gọi Search Console API, Analytics Data API và Analytics Admin API (chỉ đọc).
import type { FetchImpl } from './auth'

const GSC = 'https://www.googleapis.com/webmasters/v3'
const GA_DATA = 'https://analyticsdata.googleapis.com/v1beta'
const GA_ADMIN = 'https://analyticsadmin.googleapis.com/v1beta'

export interface GoogleClient { token: string; fetchImpl?: FetchImpl }

async function call<T>(c: GoogleClient, url: string, body?: object): Promise<T> {
  const f = c.fetchImpl ?? fetch
  for (let attempt = 1; ; attempt++) {
    const res = await f(url, {
      method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(30_000),
      headers: { authorization: `Bearer ${c.token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    })
    if (res.ok) return (await res.json()) as T
    // Quá hạn mức hoặc lỗi tạm thời: chờ rồi thử lại.
    if ((res.status === 429 || res.status >= 500) && attempt < 3) { await new Promise(r => setTimeout(r, 1000 * attempt)); continue }
    const err = (await res.json().catch(() => ({}))) as { error?: { message?: string } }
    throw new Error(`Google API ${res.status}: ${(err.error?.message ?? 'lỗi không rõ').slice(0, 200)}`)
  }
}

export interface GscSite { siteUrl: string; permissionLevel: string }
export async function listGscSites(c: GoogleClient): Promise<GscSite[]> {
  const r = await call<{ siteEntry?: GscSite[] }>(c, `${GSC}/sites`)
  return (r.siteEntry ?? []).filter(s => s.permissionLevel !== 'siteUnverifiedUser')
}

export interface GscApiRow { keys: string[]; clicks: number; impressions: number; ctr: number; position: number }

/** Phân trang tối đa `maxRows` dòng. */
export async function gscQuery(c: GoogleClient, siteUrl: string, startDate: string, endDate: string, dimensions: string[], maxRows = 50_000): Promise<GscApiRow[]> {
  const out: GscApiRow[] = []
  const size = 25_000
  for (let startRow = 0; out.length < maxRows; startRow += size) {
    const r = await call<{ rows?: GscApiRow[] }>(c, `${GSC}/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`,
      { startDate, endDate, dimensions, rowLimit: size, startRow, dataState: 'final' })
    out.push(...(r.rows ?? []))
    if ((r.rows?.length ?? 0) < size) break
  }
  return out
}

export const GA4_METRICS = ['sessions', 'totalUsers', 'newUsers', 'engagedSessions', 'engagementRate', 'averageSessionDuration'] as const

/** Số theo ngày của đúng các hostname (một property có thể phục vụ nhiều web). */
export async function ga4Daily(c: GoogleClient, propertyId: string, hostnames: string[], startDate: string, endDate: string): Promise<{ date: string; values: number[] }[]> {
  const r = await call<{ rows?: { dimensionValues: { value: string }[]; metricValues: { value: string }[] }[] }>(
    c, `${GA_DATA}/properties/${encodeURIComponent(propertyId)}:runReport`, {
      dateRanges: [{ startDate, endDate }], dimensions: [{ name: 'date' }], metrics: GA4_METRICS.map(name => ({ name })),
      dimensionFilter: { filter: { fieldName: 'hostName', inListFilter: { values: hostnames } } }, limit: 1000,
    })
  return (r.rows ?? []).map(row => {
    const d = row.dimensionValues[0].value // YYYYMMDD
    return { date: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`, values: row.metricValues.map(m => Number(m.value) || 0) }
  })
}

/** Các hostname property đang ghi nhận sessions (không lọc), nhiều nhất trước. */
export async function ga4Hostnames(c: GoogleClient, propertyId: string, startDate: string, endDate: string): Promise<string[]> {
  const r = await call<{ rows?: { dimensionValues: { value: string }[] }[] }>(
    c, `${GA_DATA}/properties/${encodeURIComponent(propertyId)}:runReport`, {
      dateRanges: [{ startDate, endDate }], dimensions: [{ name: 'hostName' }], metrics: [{ name: 'sessions' }],
      orderBys: [{ metric: { metricName: 'sessions' }, desc: true }], limit: 5,
    })
  return (r.rows ?? []).map(row => row.dimensionValues[0].value)
}

/** Mọi property service account đọc được, kèm hostname của web stream (để tự gán domain). */
export async function listGa4Properties(c: GoogleClient): Promise<{ propertyId: string; name: string; hostnames: string[] }[]> {
  const props: { propertyId: string; name: string }[] = []
  let pageToken = ''
  do {
    const r = await call<{ accountSummaries?: { propertySummaries?: { property: string; displayName: string }[] }[]; nextPageToken?: string }>(
      c, `${GA_ADMIN}/accountSummaries?pageSize=200${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`)
    for (const a of r.accountSummaries ?? []) for (const p of a.propertySummaries ?? []) props.push({ propertyId: p.property.replace('properties/', ''), name: p.displayName })
    pageToken = r.nextPageToken ?? ''
  } while (pageToken && props.length < 200)

  return Promise.all(props.map(async p => {
    try {
      const s = await call<{ dataStreams?: { webStreamData?: { defaultUri?: string } }[] }>(c, `${GA_ADMIN}/properties/${p.propertyId}/dataStreams`)
      const hostnames = (s.dataStreams ?? []).flatMap(x => {
        try { return x.webStreamData?.defaultUri ? [new URL(x.webStreamData.defaultUri).hostname.replace(/^www\./, '')] : [] } catch { return [] }
      })
      return { ...p, hostnames }
    } catch { return { ...p, hostnames: [] } }
  }))
}
