// Chuẩn hóa và kiểm tra domain do Admin nhập. Hostname này sẽ được máy chủ truy cập (uptime, quét SEO),
// nên phải là tên miền công khai: không IP, không localhost, không tên nội bộ.

export type Checked<T> = { value: T } | { error: string }

const LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/

export function normalizeHostname(input: string): Checked<string> {
  let s = input.trim().toLowerCase()
  if (!s) return { error: 'Chưa nhập địa chỉ website' }
  s = s.replace(/^https?:\/\//, '').split(/[/?#]/)[0].replace(/\.$/, '').replace(/^www\./, '')
  if (s.includes('@') || s.includes(':') || /\s/.test(s)) return { error: 'Chỉ nhập tên miền, ví dụ: tenmien.com' }
  if (/^[\d.]+$/.test(s)) return { error: 'Không nhận địa chỉ IP' }
  const labels = s.split('.')
  const tld = labels[labels.length - 1]
  if (s.length > 253 || labels.length < 2 || !labels.every(l => LABEL.test(l)) || !/^([a-z]{2,}|xn--[a-z0-9-]+)$/.test(tld)) {
    return { error: 'Tên miền không hợp lệ (ví dụ đúng: tenmien.com, tên miền tiếng Việt nhập dạng xn--)' }
  }
  if (['localhost', 'local', 'internal', 'lan', 'home', 'test', 'invalid'].includes(tld)) return { error: 'Không nhận tên miền nội bộ' }
  return { value: s }
}

/**
 * Địa chỉ property trong Search Console: `sc-domain:tenmien.com` hoặc URL https đúng tên miền đó.
 * Để trống thì dùng dạng domain property.
 */
export function normalizeGscUrl(input: string, hostname: string): Checked<string> {
  const s = input.trim()
  if (!s) return { value: `sc-domain:${hostname}` }
  if (s.toLowerCase().startsWith('sc-domain:')) {
    const host = s.slice('sc-domain:'.length).trim().toLowerCase()
    return host === hostname ? { value: `sc-domain:${host}` } : { error: `Property phải thuộc ${hostname}` }
  }
  try {
    const u = new URL(s)
    if (u.protocol !== 'https:' || u.hostname.replace(/^www\./, '') !== hostname || u.username || u.port) {
      return { error: `URL property phải là https và thuộc ${hostname}` }
    }
    return { value: `${u.origin}${u.pathname.endsWith('/') ? u.pathname : u.pathname + '/'}` }
  } catch {
    return { error: 'Property GSC nhập dạng sc-domain:tenmien.com hoặc https://tenmien.com/' }
  }
}
