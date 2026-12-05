import { describe, expect, it } from 'vitest'
import { ALL_HOSTNAMES } from '../catalog'
import { addDays } from '../dates'
import { generateGa4Daily, generateGscDaily, generateQueries, generateUptime, MOCK_DAYS } from '../mock/generator'

// Phản chiếu các CHECK trong migration 20261204000002_db_fixes.sql: dữ liệu mock phải hợp lệ,
// nếu không `npm run seed:mock` và job đồng bộ sẽ bị DB từ chối.
const END = '2026-11-30'
const FROM = addDays(END, -(MOCK_DAYS - 1))

describe('dữ liệu mock thỏa ràng buộc DB', () => {
  it('gsc_daily', () => {
    for (const h of ALL_HOSTNAMES) for (const r of generateGscDaily(h, FROM, END, END)) {
      expect(r.clicks).toBeGreaterThanOrEqual(0)
      expect(r.clicks).toBeLessThanOrEqual(r.impressions)
      expect(r.ctr).toBeGreaterThanOrEqual(0)
      expect(r.ctr).toBeLessThanOrEqual(1)
      expect(r.position).toBeGreaterThanOrEqual(0)
    }
  })
  it('gsc_queries', () => {
    for (const h of ALL_HOSTNAMES) for (const r of generateQueries(h, addDays(END, -30), END, END, 60)) {
      expect(r.clicks).toBeGreaterThanOrEqual(0)
      expect(r.clicks).toBeLessThanOrEqual(r.impressions)
      expect(r.ctr).toBeGreaterThanOrEqual(0)
      expect(r.ctr).toBeLessThanOrEqual(1)
      expect(r.position).toBeGreaterThanOrEqual(0)
    }
  })
  it('ga4_daily', () => {
    for (const h of ALL_HOSTNAMES) for (const r of generateGa4Daily(h, FROM, END, END)) {
      expect(r.newUsers).toBeLessThanOrEqual(r.totalUsers)
      expect(r.engagedSessions).toBeLessThanOrEqual(r.sessions)
      expect(r.engagementRate).toBeGreaterThanOrEqual(0)
      expect(r.engagementRate).toBeLessThanOrEqual(1)
      expect(r.avgSessionDuration).toBeGreaterThanOrEqual(0)
    }
  })
  it('uptime_checks', () => {
    for (const h of ALL_HOSTNAMES) for (const u of generateUptime(h, new Date('2026-12-04T00:00:00Z'))) {
      if (u.statusCode != null) {
        expect(u.statusCode).toBeGreaterThanOrEqual(100)
        expect(u.statusCode).toBeLessThanOrEqual(599)
      }
      if (u.responseMs != null) expect(u.responseMs).toBeGreaterThanOrEqual(0)
    }
  })
  it('loại cảnh báo của rules engine nằm trong danh sách CHECK', async () => {
    const { DEFAULT_ALERT_PARAMS } = await import('../rules/alerts')
    const allowed = ['click_drop', 'position_drop', 'slow_response', 'site_down', 'index_drop']
    for (const t of Object.keys(DEFAULT_ALERT_PARAMS)) expect(allowed).toContain(t)
  })
})
