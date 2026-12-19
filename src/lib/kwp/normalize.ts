import { ERROR_TEXT } from './client'
import { KwpError, type KwpRow } from './types'

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** Dữ liệu từ ngoài: kiểm từng trường, thiếu trường thì để null chứ không làm vỡ cả bảng. Sắp xếp theo volume giảm dần. */
export function normalizeRows(raw: unknown): KwpRow[] {
  if (!Array.isArray(raw)) throw new KwpError('bad_response', ERROR_TEXT.bad_response)
  const rows: KwpRow[] = []
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue
    const o = r as Record<string, unknown>
    const keyword = typeof o.keyword === 'string' ? o.keyword.trim() : ''
    if (!keyword) continue
    rows.push({
      keyword,
      volume: num(o.results) ?? 0,
      trend: Array.isArray(o.trend) ? o.trend.map(v => num(v) ?? 0) : [],
      competition: num(o.competition_level),
      minCpc: num(o.minCPC),
      maxCpc: num(o.maxCPC),
      difficulty: num(o.difficulty),
      isQuestion: o.isQuestion === true,
      type: typeof o.keywordType === 'string' ? o.keywordType : null,
    })
  }
  return rows.sort((a, b) => b.volume - a.volume || a.keyword.localeCompare(b.keyword, 'vi'))
}
