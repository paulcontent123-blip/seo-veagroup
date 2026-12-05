import { createHash, timingSafeEqual } from 'node:crypto'

export type CronAuth = 'ok' | 'unauthorized' | 'not_configured'

/** Chuỗi bí mật ngắn hơn mức này bị coi là chưa cấu hình (tránh đặt secret yếu như "123"). */
export const MIN_SECRET_LENGTH = 16

const digest = (s: string) => createHash('sha256').update(s).digest()

/**
 * Kiểm `Authorization: Bearer <CRON_SECRET>`. Hash cả hai vế trước khi so để độ dài bằng nhau
 * và so bằng hàm thời gian không đổi. Thiếu cấu hình thì KHÔNG bao giờ cho qua.
 */
export function checkCronAuth(header: string | null | undefined, secret: string | undefined): CronAuth {
  if (!secret || secret.length < MIN_SECRET_LENGTH) return 'not_configured'
  const m = /^Bearer (.+)$/.exec(header ?? '')
  if (!m) return 'unauthorized'
  return timingSafeEqual(digest(m[1]), digest(secret)) ? 'ok' : 'unauthorized'
}
