import { generateGa4Daily, generateGscDaily, generateQueries } from '../mock/generator'
import type { DataProvider } from './types'

/** Bọc các hàm sinh dữ liệu có seed cố định. `dataEnd` = ngày cuối cùng có số liệu. */
export function createMockProvider(dataEnd: string): DataProvider {
  return {
    kind: 'mock',
    fetchGscDaily: async (h, from, to) => generateGscDaily(h, from, to, dataEnd),
    fetchGscQueries: async (h, from, to, limit) => generateQueries(h, from, to, dataEnd, limit),
    // Không mô phỏng số theo trang: thiếu thì ghi "chưa có dữ liệu".
    fetchGscPageQueries: async () => null,
    fetchGa4Daily: async (h, from, to) => generateGa4Daily(h, from, to, dataEnd),
  }
}
