// Kiểm tra cấp website (spec 007): chỉ thu dữ kiện, luật nằm ở rules.ts.
import tls from 'node:tls'

export interface CertFact { host: string; error: string | null; daysLeft: number | null }
export interface HttpFact { host: string; status: number; location: string | null; ok: boolean }
export interface RobotsFact {
  status: number | null
  html: boolean
  bytes: number
  sitemaps: { value: string; absolute: boolean; status: number | null }[]
  blockedGoogle: string[]
  blockedBing: string[]
}
export interface BadCanonical { target: string; reason: string }
export interface SiteChecks {
  origin: string
  robots: RobotsFact
  certs: CertFact[]
  http: HttpFact[]
  badCanonicals: BadCanonical[]
  /** Mã trả về khi mở một địa chỉ chắc chắn không tồn tại. */
  missingStatus?: number | null
  /** Địa chỉ thuộc tên miền khác (thường là localhost) trong robots.txt và trong sitemap. */
  foreign?: { robots: string[]; sitemap: string[]; sitemapCount: number }
  /** Trang chủ khi vào từ Google bằng trình duyệt, so với khi Googlebot đọc. null: không so được. */
  disguise?: { userUrl: string; botUrl: string; userTitle: string | null; botTitle: string | null; botOnlyHosts: string[] } | null
  /** Host còn lại (www hoặc không www) và mã trả về khi KHÔNG đi theo chuyển hướng. */
  otherHost?: { host: string; status: number } | null
}

export async function checkOtherHost(mainHost: string, fetchImpl: typeof fetch = fetch): Promise<{ host: string; status: number } | null> {
  const host = mainHost.startsWith('www.') ? mainHost.slice(4) : `www.${mainHost}`
  try {
    const res = await fetchImpl(`https://${host}/`, { redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) })
    await res.body?.cancel().catch(() => {})
    return { host, status: res.status }
  } catch { return null }
}

const TIMEOUT_MS = 6_000
export const bareAndWww = (hostname: string) => { const bare = hostname.replace(/^www\./, ''); return [bare, `www.${bare}`] }

/** null: không kết nối được (tên miền không tồn tại, cổng đóng) → không kết luận gì về chứng chỉ. */
export function checkCert(host: string, now = Date.now()): Promise<CertFact | null> {
  return new Promise(resolve => {
    const socket = tls.connect({ host, port: 443, servername: host, rejectUnauthorized: false })
    const done = (v: CertFact | null) => { socket.destroy(); resolve(v) }
    socket.setTimeout(TIMEOUT_MS, () => done(null))
    socket.on('error', () => done(null))
    socket.on('secureConnect', () => {
      const until = Date.parse(socket.getPeerCertificate().valid_to ?? '')
      done({
        host,
        error: socket.authorized ? null : String(socket.authorizationError),
        daysLeft: Number.isNaN(until) ? null : Math.floor((until - now) / 86_400_000),
      })
    })
  })
}

/** HTTP phải chuyển MỘT bước 301/308 thẳng tới https của host chính. Không đi theo chuyển hướng. */
export async function checkHttpRedirect(host: string, mainHost: string, fetchImpl: typeof fetch = fetch): Promise<HttpFact | null> {
  try {
    const res = await fetchImpl(`http://${host}/`, { redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) })
    await res.body?.cancel().catch(() => {})
    if (res.status >= 400) return null   // máy chủ chặn công cụ hoặc đang lỗi: không kết luận
    const location = res.headers.get('location')
    let target: URL | null = null
    try { target = location ? new URL(location, `http://${host}/`) : null } catch { /* location hỏng */ }
    const ok = (res.status === 301 || res.status === 308) && target?.protocol === 'https:' && target.hostname === mainHost
    return { host, status: res.status, location, ok }
  } catch { return null }
}
