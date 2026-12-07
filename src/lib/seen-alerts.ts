// "Đã xem" cảnh báo theo từng người trên từng trình duyệt (như chấm thông báo thông thường).
// Khóa gồm cả mức độ: cảnh báo tăng từ High lên Critical sẽ được báo lại.

export interface BadgeAlert { id: string; severity: string }

export const alertKey = (a: BadgeAlert) => `${a.id}:${a.severity}`

export function parseSeen(raw: string | null): Set<string> {
  try {
    const v: unknown = JSON.parse(raw ?? '[]')
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
  } catch {
    return new Set()
  }
}

export const unseenAlerts = (alerts: BadgeAlert[], seen: Set<string>) => alerts.filter(a => !seen.has(alertKey(a)))
