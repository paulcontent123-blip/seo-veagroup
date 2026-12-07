// Gán property GA4 cho domain. Một property phục vụ nhiều domain; mỗi domain chỉ thuộc một property.
import { normalizeHostname } from '../domains/validate'

export type Mapping = Record<string, string[]>

export const isPropertyId = (s: string) => /^\d{6,15}$/.test(s)

/** Đọc JSON dạng {"123456789": ["a.com", "b.com"]}. */
export function parseMapping(text: string): { value: Mapping } | { error: string } {
  let raw: unknown
  try { raw = JSON.parse(text) } catch { return { error: 'JSON không hợp lệ' } }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { error: 'Định dạng đúng: {"propertyId": ["domain1", "domain2"]}' }
  const out: Mapping = {}
  const seen = new Map<string, string>()
  const entries = Object.entries(raw as Record<string, unknown>)
  if (!entries.length) return { error: 'Chưa có property nào' }
  if (entries.length > 200) return { error: 'Quá nhiều property (tối đa 200)' }
  for (const [id, hosts] of entries) {
    if (!isPropertyId(id)) return { error: `Property ID phải là dãy số: "${id.slice(0, 30)}"` }
    if (!Array.isArray(hosts) || !hosts.length || hosts.length > 100) return { error: `Property ${id}: cần một danh sách domain` }
    out[id] = []
    for (const h of hosts) {
      const n = normalizeHostname(String(h))
      if ('error' in n) return { error: `Property ${id}: "${String(h).slice(0, 40)}" không phải tên miền hợp lệ` }
      const other = seen.get(n.value)
      if (other && other !== id) return { error: `${n.value} bị gán cho hai property (${other} và ${id})` }
      if (!other) { seen.set(n.value, id); out[id].push(n.value) }
    }
  }
  return { value: out }
}
