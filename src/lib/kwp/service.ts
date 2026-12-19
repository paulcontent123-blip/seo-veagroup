// Chạy một lần Keyword Research: bộ nhớ đệm 24 giờ, giới hạn credit ngày, gọi API, ghi usage và kết quả.
// Phụ thuộc vào KwpStore (Supabase ở môi trường thật, bản giả trong test) và `fetch` truyền vào.
import { kwpIdeas, kwpVolume } from './client'
import { dailyAllowance, estimateCredits } from './cost'
import { cacheKey, CACHE_HOURS, runExclusive } from './guard'
import { normalizeRows } from './normalize'
import { KwpError, type KwpInput, type KwpRow } from './types'

export interface KwpStore {
  getKey(): Promise<string | null>
  dailyLimit(): Promise<number>
  usedToday(): Promise<number>
  findCached(kind: string, seed: string, sinceIso: string): Promise<{ id: string; createdAt: string; rows: KwpRow[] } | null>
  recordUsage(credits: number): Promise<void>
  saveRun(run: { kind: string; seed: string; rows: KwpRow[]; credits: number; userId: string }): Promise<{ id: string; createdAt: string }>
}

export type ResearchResult =
  | { ok: true; rows: KwpRow[]; cached: boolean; createdAt: string; credits: number; remainingToday: number }
  | { ok: false; error: string; retryAfter?: number }

export async function runResearch(
  store: KwpStore, input: KwpInput, userId: string, f: typeof fetch = fetch, now: () => Date = () => new Date(),
): Promise<ResearchResult> {
  const { kind, seed } = cacheKey(input)
  const since = new Date(now().getTime() - CACHE_HOURS * 3_600_000).toISOString()
  const hit = await store.findCached(kind, seed, since)
  if (hit) {
    const [limit, used] = await Promise.all([store.dailyLimit(), store.usedToday()])
    return { ok: true, rows: hit.rows, cached: true, createdAt: hit.createdAt, credits: 0, remainingToday: Math.max(0, limit - used) }
  }

  const cost = estimateCredits(input.kind, input.keywords.length)
  // Trong hàng đợi để hai lần bấm gần nhau không cùng vượt giới hạn: kiểm lại ngay trước khi gọi.
  return runExclusive(async (): Promise<ResearchResult> => {
    const [limit, used, key] = await Promise.all([store.dailyLimit(), store.usedToday(), store.getKey()])
    if (!key) return { ok: false, error: 'Chưa kết nối keywordplanner.vn. Admin vào Settings để lưu API key.' }
    const room = dailyAllowance(used, limit, cost)
    if (!room.allowed) {
      return { ok: false, error: `Vượt giới hạn credit hôm nay: lần này cần ${cost}, còn ${room.remaining} (giới hạn ${limit}/ngày). Admin có thể chỉnh ở Settings.` }
    }
    try {
      const res = input.kind === 'ideas' ? await kwpIdeas(key, input, f) : await kwpVolume(key, input, f)
      const rows = normalizeRows(res.rawRows)
      const credits = res.usage.units ?? cost
      // Đã tốn credit thì kết quả phải tới tay người dùng dù ghi sổ hay lưu bản sao lỗi (chỉ mất bộ nhớ đệm).
      await store.recordUsage(credits).catch(() => undefined)
      const run = await store.saveRun({ kind, seed, rows, credits, userId }).catch(() => null)
      return { ok: true, rows, cached: false, createdAt: run?.createdAt ?? now().toISOString(), credits, remainingToday: Math.max(0, limit - used - credits) }
    } catch (e) {
      // Lỗi không tính credit và không lưu kết quả. Thông báo của KwpError là chuỗi cố định, không chứa key.
      if (e instanceof KwpError) return { ok: false, error: e.message, retryAfter: e.retryAfter }
      return { ok: false, error: 'Không chạy được Keyword Research. Thử lại sau.' }
    }
  })
}
