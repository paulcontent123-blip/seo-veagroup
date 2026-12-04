import type { AlertRow, DataSourceKind, Domain, Ga4Day, GscDay, GscQueryRow, UptimeCheck } from '../types'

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
  uptime(hostname?: string): Promise<UptimeCheck[]>
  alerts(): Promise<AlertRow[]>
  /** Lần đồng bộ thành công gần nhất (ISO) hoặc null. */
  lastSync(): Promise<string | null>
}
