import type { HourBar, RankRow } from '../keywords/view'
import type { AlertRow, AlertStatus, DataSourceKind, Domain, Ga4Day, GscDay, GscQueryRow, MemberRef, TaskFilter, TaskRow, UptimeCheck } from '../types'

/** Giao diện đọc dữ liệu. Giao diện web chỉ biết interface này, không biết nguồn là mock hay Postgres. */
export interface Repo {
  /** Ngày cuối cùng có dữ liệu GSC. */
  dataEnd(): string
  /** 'mock' nếu dữ liệu đang xem có dòng mô phỏng. */
  sourceKind(): Promise<DataSourceKind>
  listDomains(): Promise<Domain[]>
  gscDaily(from: string, to: string, hostname?: string): Promise<GscDay[]>
  gscQueries(hostname: string, from: string, to: string): Promise<GscQueryRow[]>
  ga4Daily(from: string, to: string, hostname?: string): Promise<Ga4Day[]>
  /** `days`: số ngày gần nhất (mặc định 3, đủ cho luật cảnh báo). */
  uptime(hostname?: string, days?: number): Promise<UptimeCheck[]>
  /**
   * Thứ hạng từ khóa 7 ngày gần nhất tới `end` so với 7 ngày trước đó, theo từng web.
   * Có `hostname`: mọi từ khóa đủ lượt hiển thị của web đó. Không có: chỉ từ khóa có đủ lượt ở cả hai kỳ (đủ để tính bậc thay đổi).
   */
  keywordRanks(end: string, hostname?: string): Promise<Map<string, RankRow[]>>
  /** 24 ô giờ của từng domain có đo trong 24 giờ qua. */
  uptimeBars(): Promise<Map<string, HourBar[]>>
  /** Lần đo mới nhất của từng domain trong `days` ngày; `okOnly`: chỉ tính lần đo thành công. */
  lastChecks(days: number, okOnly?: boolean): Promise<Map<string, UptimeCheck>>
  /** Tối đa `limit` lần đo gần nhất của một domain (30 ngày), cũ trước mới sau. */
  recentUptime(hostname: string, limit: number): Promise<UptimeCheck[]>
  /** Mặc định chỉ cảnh báo đang hoạt động (open, acked). */
  alerts(statuses?: AlertStatus[]): Promise<AlertRow[]>
  alertById(id: string): Promise<AlertRow | null>
  /** Việc cần làm chỉ có khi chạy với Supabase (chế độ dev bộ nhớ trả false và danh sách rỗng). */
  readonly tasksSupported: boolean
  tasks(filter?: TaskFilter): Promise<TaskRow[]>
  openTaskCount(assigneeId: string): Promise<number>
  /** Danh bạ thành viên đang hoạt động (chọn người nhận việc). */
  members(): Promise<MemberRef[]>
  /** Lần đồng bộ thành công gần nhất (ISO) hoặc null. */
  lastSync(): Promise<string | null>
}
