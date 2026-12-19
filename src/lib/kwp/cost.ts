import type { KwpKind } from './types'

export const IDEAS_CREDITS = 2
export const VOLUME_KEYWORDS_PER_CREDIT = 10
/** Mặc định của app; luôn nhỏ hơn mức 10% credit của gói (Starter 10.000 → 1.000/ngày). */
export const DEFAULT_DAILY_CREDITS = 200

/** Ý tưởng: 2 credit mỗi lần. Volume: 1 credit cho mỗi 10 từ khóa, làm tròn lên. */
export function estimateCredits(kind: KwpKind, keywordCount: number): number {
  if (kind === 'ideas') return IDEAS_CREDITS
  return Math.max(1, Math.ceil(keywordCount / VOLUME_KEYWORDS_PER_CREDIT))
}

/** Còn bao nhiêu credit hôm nay và lần chạy này có vượt không. */
export function dailyAllowance(usedToday: number, dailyLimit: number, cost: number) {
  const remaining = Math.max(0, dailyLimit - usedToday)
  return { remaining, allowed: cost <= remaining }
}
