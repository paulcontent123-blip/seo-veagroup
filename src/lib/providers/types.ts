import type { DataSourceKind, Ga4Day, GscDay, GscQueryRow } from '../types'

/**
 * Nguồn dữ liệu GSC/GA4 (ROADMAP 4.2). Cả mock và live trả cùng dạng đã chuẩn hóa,
 * nên phần đồng bộ không cần biết đang dùng nguồn nào. Ping uptime nằm ngoài interface này
 * (luôn là HTTP thật, xem jobs/ping.ts).
 */
export interface DataProvider {
  readonly kind: DataSourceKind
  fetchGscDaily(hostname: string, from: string, to: string): Promise<GscDay[]>
  fetchGscQueries(hostname: string, from: string, to: string, limit: number): Promise<GscQueryRow[]>
  fetchGa4Daily(hostname: string, from: string, to: string): Promise<Ga4Day[]>
}
