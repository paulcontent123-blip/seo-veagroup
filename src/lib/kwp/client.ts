// Client gọi API keywordplanner.vn. `fetch` truyền vào được để test không gọi mạng thật.
// Thông báo lỗi là chuỗi cố định tiếng Việt: không chép nội dung phản hồi của máy chủ, không bao giờ chứa key.
import { KwpError, type KwpErrorCode, type KwpInput, type KwpUsage } from './types'

const BASE = 'https://keywordplanner.vn/api/v1'
export const TIMEOUT_MS = 60_000
type FetchLike = typeof fetch

export const ERROR_TEXT: Record<KwpErrorCode, string> = {
  unauthorized: 'API key sai, đã bị thu hồi hoặc chưa được gửi.',
  plan_no_api: 'Gói keywordplanner.vn hiện tại không có API (cần Starter hoặc Pro).',
  invalid_input: 'keywordplanner.vn từ chối dữ liệu gửi lên. Kiểm tra từ khóa và domain.',
  quota_exceeded: 'Đã hết credit của tháng ở keywordplanner.vn.',
  daily_limit: 'Đã chạm giới hạn API trong ngày của keywordplanner.vn. Thử lại vào ngày mai.',
  rate_limited: 'Gọi quá nhiều lần trong một phút. Chờ rồi thử lại.',
  too_many_concurrent: 'Có quá nhiều yêu cầu chạy cùng lúc ở keywordplanner.vn. Thử lại sau ít giây.',
  source_unavailable: 'Nguồn dữ liệu từ khóa của keywordplanner.vn đang gián đoạn. Thử lại sau.',
  network: 'Không kết nối được tới keywordplanner.vn (mạng hoặc quá thời gian chờ).',
  bad_response: 'keywordplanner.vn trả dữ liệu không đúng định dạng dự kiến.',
}

const fail = (code: KwpErrorCode, retryAfter?: number): never => {
  const wait = code === 'rate_limited' && retryAfter ? ` Chờ khoảng ${retryAfter} giây.` : ''
  throw new KwpError(code, ERROR_TEXT[code] + wait, retryAfter)
}

/** Mã lỗi 429 có nhiều loại; tài liệu không mô tả body lỗi nên tìm tên mã trong chuỗi JSON. Không rõ thì coi là quá số lần gọi. */
export function classify(status: number, bodyText: string): KwpErrorCode {
  const t = bodyText.toUpperCase()
  if (status === 401) return 'unauthorized'
  if (status === 403) return 'plan_no_api'
  if (status === 400) return 'invalid_input'
  if (status === 503) return 'source_unavailable'
  if (status === 429) {
    if (t.includes('QUOTA_EXCEEDED')) return 'quota_exceeded'
    if (t.includes('DAILY_LIMIT')) return 'daily_limit'
    if (t.includes('TOO_MANY_CONCURRENT')) return 'too_many_concurrent'
    return 'rate_limited'
  }
  if (status >= 500) return 'source_unavailable'
  return 'bad_response'
}

async function call(key: string, path: string, init: { method: 'GET' | 'POST'; body?: unknown }, f: FetchLike): Promise<{ json: unknown; headers: Headers }> {
  let res: Response
  try {
    res = await f(BASE + path, {
      method: init.method,
      headers: { Authorization: `Bearer ${key}`, ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    })
  } catch {
    return fail('network')
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    const retry = Number(res.headers.get('retry-after'))
    return fail(classify(res.status, text), Number.isFinite(retry) && retry > 0 ? Math.ceil(retry) : undefined)
  }
  try {
    return { json: await res.json(), headers: res.headers }
  } catch {
    return fail('bad_response')
  }
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {})

/** /usage thật (đã kiểm 19/12): `{ ok, data: { plan, apiIncluded, limit, used, remaining, perDay, ... } }`. Ideas/volume đặt `usage: { units, ... }` ở vỏ ngoài (theo tài liệu, chưa kiểm vì gói thử không có API), nên đọc từ cả `usage`, `data`, vỏ ngoài và header. */
export function parseUsage(json: unknown, headers?: Headers): KwpUsage {
  const root = obj(json)
  const layers = [obj(root.usage), obj(root.data), root]
  const pick = (k: string) => layers.map(l => l[k]).find(v => v !== undefined)
  const h = (k: string) => { const v = Number(headers?.get(k)); return headers?.get(k) && Number.isFinite(v) ? v : null }
  const plan = pick('plan') ?? headers?.get('x-plan')
  return {
    plan: typeof plan === 'string' ? plan : null,
    apiIncluded: typeof pick('apiIncluded') === 'boolean' ? (pick('apiIncluded') as boolean) : null,
    used: num(pick('used')),
    limit: num(pick('limit')) ?? h('x-requests-limit-month'),
    remaining: num(pick('remaining')) ?? h('x-requests-remaining-month'),
    units: num(pick('units')),
  }
}

export async function kwpUsage(key: string, f: FetchLike = fetch): Promise<KwpUsage> {
  const { json, headers } = await call(key, '/usage', { method: 'GET' }, f)
  return parseUsage(json, headers)
}

export interface KwpResponse { rawRows: unknown; usage: KwpUsage }

function unwrap(json: unknown, headers: Headers): KwpResponse {
  const root = obj(json)
  if (root.ok === false) return fail('bad_response')
  return { rawRows: obj(root.data).keywords, usage: parseUsage(json, headers) }
}

export async function kwpIdeas(key: string, input: Pick<KwpInput, 'keywords' | 'targetSite' | 'limit'>, f: FetchLike = fetch): Promise<KwpResponse> {
  const body = {
    keywords: input.keywords, country: 'vn', lang: 'vi', limit: input.limit, sortBy: 'resultDESC',
    ...(input.targetSite ? { targetSite: input.targetSite } : {}),
  }
  const { json, headers } = await call(key, '/keywords/ideas', { method: 'POST', body }, f)
  return unwrap(json, headers)
}

export async function kwpVolume(key: string, input: Pick<KwpInput, 'keywords'>, f: FetchLike = fetch): Promise<KwpResponse> {
  const { json, headers } = await call(key, '/keywords/volume', { method: 'POST', body: { keywords: input.keywords, country: 'vn' } }, f)
  return unwrap(json, headers)
}
