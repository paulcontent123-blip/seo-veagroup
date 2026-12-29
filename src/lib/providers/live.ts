// Nguồn dữ liệu thật: Search Console + GA4. Cùng dạng đầu ra với MockProvider.
import { z } from 'zod'
import { ga4Daily, gscQuery, type GoogleClient } from '../google/api'
import type { Ga4Day, GscDay, GscQueryRow } from '../types'
import type { DataProvider, GscPageQueryRow } from './types'

export interface LiveSources {
  /** hostname → property GSC mà service account ĐỌC ĐƯỢC. */
  gscSite: Map<string, string>
  /** hostname → Property ID GA4. */
  ga4Property: Map<string, string>
}

const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d

const count = z.number().finite().nonnegative()
const pageQueryRows = z.array(z.object({ keys: z.tuple([z.string(), z.string()]), clicks: count, impressions: count, ctr: count, position: count }))

export function createLiveProvider(client: GoogleClient, sources: LiveSources): DataProvider {
  return {
    kind: 'live',

    async fetchGscDaily(hostname, from, to): Promise<GscDay[]> {
      const site = sources.gscSite.get(hostname)
      if (!site) return []
      return (await gscQuery(client, site, from, to, ['date'])).map(r => ({
        hostname, date: r.keys[0], clicks: Math.round(r.clicks), impressions: Math.round(r.impressions),
        ctr: round(Math.min(1, r.ctr), 6), position: round(r.position, 2),
      }))
    },

    async fetchGscQueries(hostname, from, to, limit): Promise<GscQueryRow[]> {
      const site = sources.gscSite.get(hostname)
      if (!site) return []
      const perDay = new Map<string, GscQueryRow[]>()
      for (const r of await gscQuery(client, site, from, to, ['date', 'query'])) {
        const row = {
          hostname, date: r.keys[0], query: r.keys[1].slice(0, 500), clicks: Math.round(r.clicks), impressions: Math.round(r.impressions),
          ctr: round(Math.min(1, r.ctr), 6), position: round(r.position, 2),
        }
        perDay.set(row.date, [...(perDay.get(row.date) ?? []), row])
      }
      // Giữ top N từ khóa mỗi ngày (theo clicks rồi impressions).
      return [...perDay.values()].flatMap(rows => rows.sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions).slice(0, limit))
    },

    async fetchGscPageQueries(hostname, from, to): Promise<GscPageQueryRow[] | null> {
      const site = sources.gscSite.get(hostname)
      if (!site) return null
      // Sai dạng thì ném lỗi, để không xóa nhầm số đã lưu.
      const rows = pageQueryRows.parse(await gscQuery(client, site, from, to, ['query', 'page']))
      const out = new Map<string, GscPageQueryRow>()
      for (const r of rows) {
        const [rawQuery, page] = r.keys
        if (page.length > 2000) continue // quá dài cho khóa chính; cắt bớt thì thành địa chỉ khác
        const query = rawQuery.slice(0, 500)
        const key = JSON.stringify([page, query])
        if (out.has(key)) continue
        const impressions = Math.round(r.impressions)
        out.set(key, {
          page, query, impressions, clicks: Math.min(Math.round(r.clicks), impressions),
          ctr: round(Math.min(1, r.ctr), 6), position: round(r.position, 2),
        })
      }
      return [...out.values()]
    },

    async fetchGa4Daily(hostname, from, to): Promise<Ga4Day[]> {
      const property = sources.ga4Property.get(hostname)
      if (!property) return []
      return (await ga4Daily(client, property, [hostname, `www.${hostname}`], from, to)).map(({ date, values }) => {
        const [sessions, totalUsers, newUsers, engaged, rate, duration] = values
        // GA4 đôi khi trả newUsers lớn hơn totalUsers một chút; kẹp lại để khớp ràng buộc DB.
        return {
          hostname, date, sessions: Math.round(sessions), totalUsers: Math.round(totalUsers),
          newUsers: Math.round(Math.min(newUsers, totalUsers)), engagedSessions: Math.round(Math.min(engaged, sessions)),
          engagementRate: round(Math.min(1, Math.max(0, rate)), 4), avgSessionDuration: round(Math.max(0, duration), 2),
        }
      })
    },
  }
}

/** Chọn property GSC cho một domain trong danh sách service account đọc được. */
export function matchGscSite(hostname: string, configured: string | null, accessible: Set<string>): string | null {
  const options = [configured, `sc-domain:${hostname}`, `https://${hostname}/`, `https://www.${hostname}/`, `http://${hostname}/`, `http://www.${hostname}/`]
  return options.find((s): s is string => !!s && accessible.has(s)) ?? null
}
