/** Lỗi mạng tạm thời (đáng thử lại). Lỗi dữ liệu như vi phạm ràng buộc thì KHÔNG thử lại. */
export function isTransient(message: string): boolean {
  return /fetch failed|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|socket|network|timeout|timed out|\b(502|503|504)\b/i.test(message)
}

export interface RetryOptions { attempts?: number; delayMs?: number; sleep?: (ms: number) => Promise<void> }

/** Chạy `fn`; nếu ném lỗi tạm thời thì chờ (tăng dần) rồi thử lại, tối đa `attempts` lần. */
export async function withRetry<T>(fn: () => Promise<T>, opts: RetryOptions = {}): Promise<T> {
  const { attempts = 3, delayMs = 800, sleep = ms => new Promise(r => setTimeout(r, ms)) } = opts
  for (let i = 1; ; i++) {
    try {
      return await fn()
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      if (i >= attempts || !isTransient(msg)) throw e
      await sleep(delayMs * i)
    }
  }
}
