// Kiểm đầu vào (không tin dữ liệu người dùng nhập), khóa bộ nhớ đệm và hàng đợi một yêu cầu một lúc.
import type { KwpInput, KwpKind } from './types'

export const MAX_IDEA_SEEDS = 5
export const MAX_VOLUME_KEYWORDS = 100
export const MAX_KEYWORD_LENGTH = 80
export const LIMITS = [50, 100, 200] as const
export const CACHE_HOURS = 24

// Tên miền: nhãn chữ-số-gạch, có ít nhất một dấu chấm; không nhận đường dẫn hay cổng.
const HOST_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/i
const CONTROL_RE = /[\u0000-\u001f\u007f]/

export interface RawInput { kind: string; text: string; limit: number; targetSite?: string }

/** Tách từ khóa theo dòng, bỏ trùng không phân biệt hoa thường, giữ thứ tự gõ. */
export function parseKeywords(text: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const line of text.split(/\r?\n/)) {
    const k = line.replace(/\s+/g, ' ').trim()
    if (!k || seen.has(k.toLowerCase())) continue
    seen.add(k.toLowerCase())
    out.push(k)
  }
  return out
}

export function parseTargetSite(raw: string | undefined): { value?: string; error?: string } {
  const s = (raw ?? '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/+$/, '')
  if (!s) return {}
  return HOST_RE.test(s) ? { value: s } : { error: 'Domain đối thủ không hợp lệ. Nhập dạng example.com, không kèm đường dẫn.' }
}

export function validateInput(raw: RawInput): { input: KwpInput } | { error: string } {
  if (raw.kind !== 'ideas' && raw.kind !== 'volume') return { error: 'Chế độ không hợp lệ' }
  const kind: KwpKind = raw.kind
  const keywords = parseKeywords(String(raw.text ?? ''))
  const max = kind === 'ideas' ? MAX_IDEA_SEEDS : MAX_VOLUME_KEYWORDS
  if (keywords.length > max) return { error: `Tối đa ${max} từ khóa cho chế độ này (đang có ${keywords.length}).` }
  if (keywords.some(k => k.length > MAX_KEYWORD_LENGTH)) return { error: `Mỗi từ khóa tối đa ${MAX_KEYWORD_LENGTH} ký tự.` }
  if (keywords.some(k => CONTROL_RE.test(k))) return { error: 'Từ khóa chứa ký tự điều khiển không hợp lệ.' }

  if (kind === 'volume') {
    if (!keywords.length) return { error: 'Nhập ít nhất một từ khóa.' }
    return { input: { kind, keywords, limit: 0 } }
  }
  const site = parseTargetSite(raw.targetSite)
  if (site.error) return { error: site.error }
  if (!keywords.length && !site.value) return { error: 'Nhập ít nhất một từ khóa gốc hoặc domain đối thủ.' }
  const limit = (LIMITS as readonly number[]).includes(raw.limit) ? raw.limit : 50
  return { input: { kind, keywords, ...(site.value ? { targetSite: site.value } : {}), limit } }
}

/**
 * Khóa tra bộ nhớ đệm: cùng chế độ, cùng đầu vào, cùng quốc gia. Không phân biệt hoa thường, khoảng trắng và thứ tự từ khóa.
 * Chứa đúng những gì ảnh hưởng kết quả (kể cả số dòng), không chứa key.
 */
export function cacheKey(input: KwpInput, country = 'vn'): { kind: string; seed: string } {
  const kws = [...new Set(input.keywords.map(k => k.toLowerCase()))].sort()
  const parts = [country, input.kind === 'ideas' ? String(input.limit) : '', input.targetSite ?? '', ...kws]
  return { kind: `kwp_${input.kind}`, seed: parts.join('\n') }
}

/** Nhãn ngắn cho danh sách "Lần tìm gần đây". */
export function seedLabel(seed: string): string {
  const [, , site, ...kws] = seed.split('\n')
  return [...kws, ...(site ? [`@${site}`] : [])].join(', ')
}

/** Một yêu cầu chạy một lúc trong cùng một tiến trình (tránh lỗi 429 TOO_MANY_CONCURRENT). Mỗi instance serverless có hàng đợi riêng; giới hạn ngày và số lần gọi/phút vẫn do máy chủ API canh. */
let tail: Promise<unknown> = Promise.resolve()
export function runExclusive<T>(task: () => Promise<T>): Promise<T> {
  const next = tail.then(task, task)
  tail = next.catch(() => undefined)
  return next
}
