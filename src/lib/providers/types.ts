import type { DataSourceKind, Ga4Day, GscDay, GscQueryRow } from '../types'

/** Số của một từ khóa trên một trang, gộp cả khoảng ngày. */
export interface GscPageQueryRow { page: string; query: string; clicks: number; impressions: number; ctr: number; position: number }

/**
 * Nguồn dữ liệu GSC/GA4 (ROADMAP 4.2). Cả mock và live trả cùng dạng đã chuẩn hóa,
 * nên phần đồng bộ không cần biết đang dùng nguồn nào. Ping uptime nằm ngoài interface này
 * (luôn là HTTP thật, xem jobs/ping.ts).
 */
export interface DataProvider {
  readonly kind: DataSourceKind
  fetchGscDaily(hostname: string, from: string, to: string): Promise<GscDay[]>
  fetchGscQueries(hostname: string, from: string, to: string, limit: number): Promise<GscQueryRow[]>
  /** null: không lấy được cho web này (chưa có quyền, hoặc nguồn mô phỏng) → giữ nguyên dữ liệu đã lưu. */
  fetchGscPageQueries(hostname: string, from: string, to: string): Promise<GscPageQueryRow[] | null>
  fetchGa4Daily(hostname: string, from: string, to: string): Promise<Ga4Day[]>
}
