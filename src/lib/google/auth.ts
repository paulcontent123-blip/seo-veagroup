// Đăng nhập bằng service account (JWT RS256), không cần thư viện ngoài. Chỉ chạy ở máy chủ.
import { createSign } from 'node:crypto'

export interface ServiceAccount { client_email: string; private_key: string }
export type FetchImpl = typeof fetch

/** Luôn dùng địa chỉ token cố định, KHÔNG tin `token_uri` trong file người dùng dán vào. */
const TOKEN_URL = 'https://oauth2.googleapis.com/token'
export const SCOPES = ['https://www.googleapis.com/auth/webmasters.readonly', 'https://www.googleapis.com/auth/analytics.readonly']

export function parseServiceAccount(text: string): { value: ServiceAccount } | { error: string } {
  if (text.length > 20_000) return { error: 'Nội dung quá dài, không phải file khóa service account' }
  let j: Record<string, unknown>
  try { j = JSON.parse(text) } catch { return { error: 'Không phải JSON hợp lệ. Hãy dán toàn bộ nội dung file .json' } }
  if (j?.type !== 'service_account') return { error: 'File này không phải khóa service account (thiếu "type": "service_account")' }
  const email = j.client_email, key = j.private_key
  if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.iam\.gserviceaccount\.com$/.test(email)) return { error: 'Thiếu hoặc sai client_email' }
  if (typeof key !== 'string' || !key.includes('PRIVATE KEY')) return { error: 'Thiếu private_key' }
  return { value: { client_email: email, private_key: key } }
}

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')

export function signJwt(sa: ServiceAccount, scopes: string[], nowSec: number): string {
  const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: sa.client_email, scope: scopes.join(' '), aud: TOKEN_URL, iat: nowSec, exp: nowSec + 3600 })}`
  return `${unsigned}.${createSign('RSA-SHA256').update(unsigned).sign(sa.private_key).toString('base64url')}`
}

export async function getAccessToken(sa: ServiceAccount, fetchImpl: FetchImpl = fetch, now = Date.now()): Promise<string> {
  let assertion: string
  try { assertion = signJwt(sa, SCOPES, Math.floor(now / 1000)) } catch { throw new Error('private_key không đọc được (file bị sửa hoặc dán thiếu)') }
  const res = await fetchImpl(TOKEN_URL, {
    method: 'POST', signal: AbortSignal.timeout(15_000),
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  })
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; error_description?: string; error?: string }
  if (!res.ok || !body.access_token) throw new Error(`Google từ chối đăng nhập: ${body.error_description ?? body.error ?? res.status}`)
  return body.access_token
}
