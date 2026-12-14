import type { AlertDraft } from '../rules/alerts'
import type { AlertStatus } from '../types'

export interface ActiveAlert {
  id: string
  hostname: string
  type: string
  status: Extract<AlertStatus, 'open' | 'acked'>
  severity: string
  message: string
  periodStart: string | null
  periodEnd: string | null
  metrics: unknown
}

export interface Reconciled {
  toInsert: AlertDraft[]
  toUpdate: { id: string; draft: AlertDraft }[]
  toResolve: string[]
}

const key = (hostname: string, type: string) => `${hostname}|${type}`

/** JSON.stringify với khóa đã sắp xếp: jsonb của Postgres trả khóa theo thứ tự khác với object JS. */
export function stableStringify(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v)
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`
  const o = v as Record<string, unknown>
  return `{${Object.keys(o).sort().map(k => `${JSON.stringify(k)}:${stableStringify(o[k])}`).join(',')}}`
}

const same = (a: ActiveAlert, d: AlertDraft) =>
  a.severity === d.severity && a.message === d.message &&
  (a.periodStart ?? null) === (d.periodStart ?? null) && (a.periodEnd ?? null) === (d.periodEnd ?? null) &&
  stableStringify(a.metrics) === stableStringify(d.metrics)

/**
 * Đối chiếu cảnh báo vừa tính (`drafts`) với cảnh báo đang hoạt động (open/acked).
 * - Chưa có → thêm. Đã có → cập nhật nội dung, KHÔNG đổi trạng thái (acked vẫn là acked).
 * - Điều kiện hết (không còn draft) VÀ `canResolve` xác nhận có đủ số liệu → resolve; thiếu số liệu thì giữ nguyên.
 * `scope`: chỉ các loại job này được phép đụng tới; loại ngoài scope không bị đóng nhầm.
 */
export function reconcileAlerts(
  drafts: AlertDraft[], active: ActiveAlert[], scope: ReadonlySet<string>,
  canResolve: (a: ActiveAlert) => boolean = () => true,
): Reconciled {
  const wanted = new Map<string, AlertDraft>()
  for (const d of drafts) if (scope.has(d.type)) wanted.set(key(d.hostname, d.type), d)

  const current = new Map<string, ActiveAlert>()
  for (const a of active) if (scope.has(a.type)) current.set(key(a.hostname, a.type), a)

  const out: Reconciled = { toInsert: [], toUpdate: [], toResolve: [] }
  for (const [k, d] of wanted) {
    const a = current.get(k)
    if (!a) out.toInsert.push(d)
    else if (!same(a, d)) out.toUpdate.push({ id: a.id, draft: d })
  }
  for (const [k, a] of current) if (!wanted.has(k) && canResolve(a)) out.toResolve.push(a.id)
  return out
}
