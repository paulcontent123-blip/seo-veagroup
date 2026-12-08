// Không hiển thị số MÔ PHỎNG cho website mà lần kiểm tra thật gần nhất không truy cập được:
// số giả cho một web không vào được dễ bị hiểu là web đó đang chạy.

export interface Check { domain_id: string; ok: boolean; checked_at: string }

/** Các domain có lần kiểm tra MỚI NHẤT thất bại. Domain chưa từng kiểm tra thì không bị tính. */
export function unreachableIds(checks: Check[]): Set<string> {
  const latest = new Map<string, Check>()
  for (const c of checks) {
    const cur = latest.get(c.domain_id)
    if (!cur || c.checked_at > cur.checked_at) latest.set(c.domain_id, c)
  }
  return new Set([...latest.values()].filter(c => !c.ok).map(c => c.domain_id))
}

/** Bỏ dòng mô phỏng của domain không truy cập được. Dữ liệu thật (gsc/ga4) luôn được giữ. */
export const hideMockForUnreachable = <T extends { domain_id: string; source: string }>(rows: T[], unreachable: Set<string>) =>
  rows.filter(r => !(r.source === 'mock' && unreachable.has(r.domain_id)))

/** Chỉ giữ dòng của domain đang hoạt động: domain đã lưu trữ không được cộng vào tổng hay hiện cảnh báo. */
export const onlyListed = <T extends { domain_id: string }>(rows: T[], listed: ReadonlyMap<string, string>) =>
  rows.filter(r => listed.has(r.domain_id))
