import { addDays } from './dates'

export interface Period { from: string; to: string; range: string }

const ISO = /^\d{4}-\d{2}-\d{2}$/

/** Đọc kỳ xem từ URL (?range=28|90|180 hoặc ?from=&to=). Mặc định 28 ngày kết thúc ở ngày cuối có dữ liệu. */
export function parsePeriod(sp: Record<string, string | string[] | undefined>, dataEnd: string): Period {
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)
  const from = one(sp.from), to = one(sp.to)
  if (from && to && ISO.test(from) && ISO.test(to) && from <= to) {
    return { from, to: to > dataEnd ? dataEnd : to, range: 'custom' }
  }
  const r = Number(one(sp.range))
  const days = [28, 90, 180].includes(r) ? r : 28
  return { from: addDays(dataEnd, -(days - 1)), to: dataEnd, range: String(days) }
}
