import type { DataSourceKind } from '../types'
import { createMockProvider } from './mock'
import type { DataProvider } from './types'

export interface ProviderEnv { APP_ENV?: string; DATA_SOURCE?: string }

export type ProviderResolution =
  | { ok: true; provider: DataProvider }
  | { ok: false; status: 409 | 501; reason: string }

/** Chọn nguồn theo DATA_SOURCE. Chưa đặt: dev dùng mock, production coi như live. */
export function resolveProvider(env: ProviderEnv, dataEnd: string): ProviderResolution {
  const kind = (env.DATA_SOURCE ?? (env.APP_ENV === 'production' ? 'live' : 'mock')) as DataSourceKind | string
  if (kind === 'mock') {
    if (env.APP_ENV === 'production') {
      return { ok: false, status: 409, reason: 'Từ chối: APP_ENV=production không được dùng DATA_SOURCE=mock.' }
    }
    return { ok: true, provider: createMockProvider(dataEnd) }
  }
  if (kind === 'live') {
    return { ok: false, status: 501, reason: 'LiveProvider (GSC/GA4 thật) chưa được hỗ trợ, sẽ có ở P5.' }
  }
  return { ok: false, status: 409, reason: `DATA_SOURCE không hợp lệ: "${kind}" (chỉ nhận mock hoặc live).` }
}
