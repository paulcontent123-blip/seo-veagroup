// Kiểu dùng chung cho Keyword Research (keywordplanner.vn). Không chứa key.

export type KwpKind = 'ideas' | 'volume'

/** Một dòng kết quả đã chuẩn hóa. CPC tính bằng VND. */
export interface KwpRow {
  keyword: string
  volume: number
  /** 12 tháng, cũ nhất trước. Có thể rỗng. */
  trend: number[]
  competition: number | null
  minCpc: number | null
  maxCpc: number | null
  difficulty: number | null
  isQuestion: boolean
  type: string | null
}

export interface KwpUsage {
  plan: string | null
  /** Gói có cho dùng API không (`/usage` vẫn trả 200 cho gói Trial, Free, Lite). null = không rõ. */
  apiIncluded: boolean | null
  used: number | null
  limit: number | null
  remaining: number | null
  /** Credit của riêng lần gọi này (chỉ có ở ideas/volume). */
  units: number | null
}

export type KwpErrorCode =
  | 'unauthorized' | 'plan_no_api' | 'invalid_input' | 'quota_exceeded' | 'daily_limit'
  | 'rate_limited' | 'too_many_concurrent' | 'source_unavailable' | 'network' | 'bad_response'

export class KwpError extends Error {
  constructor(public code: KwpErrorCode, message: string, public retryAfter?: number) {
    super(message)
    this.name = 'KwpError'
  }
}

export interface KwpInput {
  kind: KwpKind
  keywords: string[]
  /** Chỉ cho chế độ ideas. */
  targetSite?: string
  /** Chỉ cho chế độ ideas. */
  limit: number
}
