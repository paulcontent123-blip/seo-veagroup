import { DEFAULT_ALERT_PARAMS, type AlertParams } from '../rules/alerts'

export interface AlertRuleRow { type: string; params: unknown; enabled: boolean }
export const ALERT_TYPES = Object.keys(DEFAULT_ALERT_PARAMS) as (keyof AlertParams)[]

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** Ghép `alert_rules` với giá trị mặc định. Chỉ nhận khóa đã biết có giá trị số; thiếu thì dùng mặc định. */
export function buildAlertConfig(rows: AlertRuleRow[]): { params: AlertParams; disabled: Set<string> } {
  const params = structuredClone(DEFAULT_ALERT_PARAMS) as AlertParams
  const disabled = new Set<string>()
  for (const row of rows) {
    if (!(ALERT_TYPES as string[]).includes(row.type)) continue
    const type = row.type as keyof AlertParams
    if (!row.enabled) disabled.add(type)
    if (row.params && typeof row.params === 'object') {
      const target = params[type] as Record<string, number>
      for (const [k, v] of Object.entries(row.params as Record<string, unknown>)) {
        if (k in target && isNum(v)) target[k] = v
      }
    }
  }
  return { params, disabled }
}
