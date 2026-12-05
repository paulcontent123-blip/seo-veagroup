import { addDays } from '../dates'

/**
 * Khoảng ngày còn thiếu của một domain. `lastDate` = ngày cuối đã có trong DB (null nếu chưa có gì),
 * `dataEnd` = ngày cuối cùng nguồn có số liệu (hôm nay trừ độ trễ GSC). Trả null nếu đã đủ.
 */
export function missingRange(lastDate: string | null, dataEnd: string, maxDays: number): { from: string; to: string } | null {
  const earliest = addDays(dataEnd, -(maxDays - 1))
  if (lastDate === null) return { from: earliest, to: dataEnd }
  if (lastDate >= dataEnd) return null
  const from = addDays(lastDate, 1)
  return { from: from < earliest ? earliest : from, to: dataEnd }
}
