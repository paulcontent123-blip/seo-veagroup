import { aggregateQueries, type QueryAgg } from '../aggregate'
import { addDays } from '../dates'
import type { GscQueryRow } from '../types'

export interface KeywordMove {
  query: string
  clicks: number
  prevClicks: number
  clicksDelta: number
  position: number
  prevPosition: number | null
}

export interface KeywordDiff { losers: KeywordMove[]; gainers: KeywordMove[] }

/** Bỏ từ khóa quá nhỏ: chênh lệch vài clicks không có ý nghĩa. */
export const MIN_ABS_DELTA = 3

/** So kỳ `windowDays` ngày kết thúc ở `end` với kỳ liền trước cùng độ dài. */
export function keywordDiff(rows: GscQueryRow[], end: string, windowDays = 7, limit = 5): KeywordDiff {
  const curFrom = addDays(end, -(windowDays - 1))
  const prevTo = addDays(curFrom, -1)
  const prevFrom = addDays(prevTo, -(windowDays - 1))
  const cur = aggregateQueries(rows.filter(r => r.date >= curFrom && r.date <= end), Infinity)
  const prev = new Map<string, QueryAgg>(aggregateQueries(rows.filter(r => r.date >= prevFrom && r.date <= prevTo), Infinity).map(q => [q.query, q]))

  const names = new Set([...cur.map(q => q.query), ...prev.keys()])
  const c = new Map(cur.map(q => [q.query, q]))
  const moves: KeywordMove[] = [...names].map(query => {
    const a = c.get(query), b = prev.get(query)
    return {
      query, clicks: a?.clicks ?? 0, prevClicks: b?.clicks ?? 0,
      clicksDelta: (a?.clicks ?? 0) - (b?.clicks ?? 0),
      position: a?.position ?? 0, prevPosition: b ? b.position : null,
    }
  }).filter(m => Math.abs(m.clicksDelta) >= MIN_ABS_DELTA)

  return {
    losers: moves.filter(m => m.clicksDelta < 0).sort((x, y) => x.clicksDelta - y.clicksDelta).slice(0, limit),
    gainers: moves.filter(m => m.clicksDelta > 0).sort((x, y) => y.clicksDelta - x.clicksDelta).slice(0, limit),
  }
}
