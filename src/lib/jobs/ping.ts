export interface PingResult {
  ok: boolean
  statusCode: number | null
  responseMs: number | null
  error: string | null
}

export interface PingOptions {
  timeoutMs?: number
  maxRedirects?: number
  fetchImpl?: typeof fetch
  now?: () => number
}

export const PING_USER_AGENT = 'VEA-SEO-Uptime/1.0 (+kiem-tra-dinh-ky)'

/** Chỉ cho phép chuyển hướng tới https và hostname thường, không phải IP hay localhost (chống SSRF qua redirect). */
function safeHttpsTarget(url: URL): boolean {
  if (url.protocol !== 'https:') return false
  const h = url.hostname.toLowerCase()
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.internal') || h.endsWith('.local')) return false
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h) || h.includes(':') || h.startsWith('[')) return false
  return true
}

/**
 * GET https://<hostname>/ từ phía server. `hostname` luôn lấy từ bảng domains, không nhận từ người gọi.
 * ok = trạng thái cuối cùng 2xx/3xx. Lỗi mạng: statusCode null, ok false, error có nội dung.
 */
export async function pingOne(hostname: string, opts: PingOptions = {}): Promise<PingResult> {
  const { timeoutMs = 10_000, maxRedirects = 3, fetchImpl = fetch, now = Date.now } = opts
  const start = now()
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    let url = new URL(`https://${hostname}/`)
    if (!safeHttpsTarget(url)) return { ok: false, statusCode: null, responseMs: null, error: 'hostname không hợp lệ' }
    for (let hop = 0; ; hop++) {
      const res = await fetchImpl(url, {
        method: 'GET', redirect: 'manual', signal: ctrl.signal, cache: 'no-store',
        headers: { 'user-agent': PING_USER_AGENT, accept: '*/*' },
      })
      const location = res.headers.get('location')
      if (res.status >= 300 && res.status < 400 && location && hop < maxRedirects) {
        await res.body?.cancel().catch(() => {})
        const next = new URL(location, url)
        if (!safeHttpsTarget(next)) {
          return { ok: false, statusCode: res.status, responseMs: now() - start, error: `chuyển hướng tới địa chỉ không cho phép (${next.protocol}//${next.hostname})` }
        }
        url = next
        continue
      }
      await res.body?.cancel().catch(() => {})
      return { ok: res.status >= 200 && res.status < 400, statusCode: res.status, responseMs: now() - start, error: null }
    }
  } catch (e) {
    const err = e as { name?: string; message?: string; cause?: { code?: string } }
    const msg = err.name === 'AbortError' ? 'timeout' : (err.cause?.code ?? err.message ?? 'lỗi không rõ')
    return { ok: false, statusCode: null, responseMs: null, error: String(msg).slice(0, 200) }
  } finally {
    clearTimeout(timer)
  }
}
