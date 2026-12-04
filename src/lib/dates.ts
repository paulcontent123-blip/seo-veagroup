// Ngày làm việc theo UTC, dạng chuỗi YYYY-MM-DD, tránh lệch múi giờ.

export const iso = (d: Date) => d.toISOString().slice(0, 10)

export function addDays(date: string, n: number): string {
  const d = new Date(date + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return iso(d)
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000)
}

export function eachDay(from: string, to: string): string[] {
  const out: string[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d)
  return out
}

export function weekday(date: string): number {
  return new Date(date + 'T00:00:00Z').getUTCDay()
}

/** Ngày cuối cùng GSC có số liệu: trễ khoảng 3 ngày. */
export const GSC_LAG_DAYS = 3
export const lastDataDate = (today: string) => addDays(today, -GSC_LAG_DAYS)
