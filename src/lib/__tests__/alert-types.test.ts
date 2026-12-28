// Công tắc loại cảnh báo (thay đổi 030): quyền, thứ tự ghi, và job tôn trọng loại bị tắt.
import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'

interface Call { table: string; op: string; payload?: unknown; filters: [string, unknown][] }
const h = vi.hoisted(() => ({ role: 'admin' as 'viewer' | 'admin', calls: [] as unknown[], audits: [] as unknown[][], closeError: null as string | null, rows: [] as unknown[] }))

/** Client giả: ghi lại từng câu lệnh theo thứ tự. */
const fakeSb = () => ({
  from(table: string) {
    const call: Call = { table, op: '', filters: [] }
    const q: Record<string, unknown> = {}
    const op = (name: string) => (payload?: unknown) => { if (!call.op) { call.op = name; call.payload = payload; h.calls.push(call) } return q }
    for (const n of ['upsert', 'update', 'insert', 'select']) q[n] = op(n)
    for (const n of ['eq', 'in']) q[n] = (c: string, v: unknown) => { call.filters.push([c, v]); return q }
    q.then = (ok: (v: unknown) => unknown) => ok(
      table === 'alerts' && call.op === 'update' && h.closeError ? { data: null, error: { message: h.closeError } }
        : { data: call.op === 'update' ? [{ id: 'a1' }, { id: 'a2' }] : h.rows, error: null })
    return q
  },
})
vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }))
vi.mock('@/lib/users/session', () => ({ requireAdmin: async () => (h.role === 'admin' ? { ok: true, me: { userId: 'u1' } } : { ok: false, error: 'Không có quyền' }) }))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => fakeSb(), supabaseConfigured: () => true }))
vi.mock('@/lib/users/admin-api', () => ({ writeAuditLog: async (...a: unknown[]) => { h.audits.push(a) } }))

import { setAlertEnabled } from '../../app/(dashboard)/settings/actions'
import { applyAlerts, UPTIME_ALERT_SCOPE } from '../jobs/alerts-io'
import { ALERT_TYPES } from '../jobs/rules-config'
import { DEFAULT_ALERT_PARAMS, type UptimeStats } from '../rules/alerts'
import { ALERT_TYPE_LIST, confirmDisableText, isAlertType } from '../settings/alert-types'

const calls = () => h.calls as Call[]
beforeEach(() => { h.role = 'admin'; h.calls = []; h.audits = []; h.closeError = null; h.rows = [] })

describe('danh sách loại cảnh báo', () => {
  it('khớp đúng các loại hệ thống tính, từ chối tên lạ', () => {
    expect([...ALERT_TYPE_LIST].sort()).toEqual([...ALERT_TYPES].sort())
    for (const bad of ['', 'toString', 'la', null, 1]) expect(isAlertType(bad)).toBe(false)
  })
  it('hộp xác nhận nêu số cảnh báo sẽ đóng; web sập có câu nhắc riêng', () => {
    expect(confirmDisableText('slow_response', 5)).toContain('5 cảnh báo')
    expect(confirmDisableText('slow_response', 5)).not.toContain('CHÚ Ý')
    expect(confirmDisableText('site_down', 0)).toContain('CHÚ Ý')
  })
})

describe('setAlertEnabled', () => {
  it('Viewer và loại không hợp lệ bị từ chối trước khi chạm DB', async () => {
    h.role = 'viewer'
    expect(await setAlertEnabled('slow_response', false)).toHaveProperty('error')
    h.role = 'admin'
    expect(await setAlertEnabled('toString', false)).toHaveProperty('error')
    expect(h.calls).toHaveLength(0)
    expect(h.audits).toHaveLength(0)
  })
  it('tắt: lưu trạng thái trước, đóng sau, chỉ đúng loại, không đụng ngưỡng, có nhật ký', async () => {
    expect((await setAlertEnabled('slow_response', false))?.ok).toContain('đóng 2 cảnh báo')
    expect(calls().map(c => `${c.table}.${c.op}`)).toEqual(['alert_rules.upsert', 'alerts.update'])
    expect(calls()[0].payload).toEqual({ type: 'slow_response', enabled: false })
    expect(calls()[1].payload).toMatchObject({ status: 'resolved', resolved_by: 'u1' })
    expect(calls()[1].filters).toEqual([['type', 'slow_response'], ['status', ['open', 'acked']]])
    expect(h.audits).toHaveLength(1)
  })
  it('bật: không đụng tới cảnh báo', async () => {
    expect(await setAlertEnabled('slow_response', true)).toHaveProperty('ok')
    expect(calls().map(c => c.table)).toEqual(['alert_rules'])
  })
  it('đóng cảnh báo lỗi: vẫn báo đã tắt, nói rõ sẽ tự đóng sau', async () => {
    h.closeError = 'mất kết nối'
    expect((await setAlertEnabled('slow_response', false))?.ok).toMatch(/Đã tắt.*tự đóng/)
  })
})

describe('job uptime tôn trọng loại bị tắt', () => {
  const uptime = new Map<string, UptimeStats>([['a.com', { okCount: 10, okAvgMs: 1800, hasOk: true, tail: [] }]])
  const run = (disabled: string[]) => applyAlerts(fakeSb() as unknown as SupabaseClient, [{ id: 'd1', hostname: 'a.com' }], '2026-12-25', [], uptime, DEFAULT_ALERT_PARAMS, new Set(disabled), UPTIME_ALERT_SCOPE)

  it('đang bật thì mở cảnh báo, tắt thì không', async () => {
    expect((await run([])).opened).toBe(1)
    expect((await run(['slow_response'])).opened).toBe(0)
  })
  it('tắt loại này không đóng loại khác', async () => {
    const base = { domain_id: 'd1', status: 'open', severity: 'high', message: '', period_start: null, period_end: null, metrics: {} }
    h.rows = [{ ...base, id: 'slow', type: 'slow_response' }, { ...base, id: 'drop', type: 'click_drop' }]
    expect((await run(['slow_response'])).resolved).toBe(1)
    expect(calls().find(c => c.op === 'update')?.filters).toEqual([['id', ['slow']]])
  })
})
