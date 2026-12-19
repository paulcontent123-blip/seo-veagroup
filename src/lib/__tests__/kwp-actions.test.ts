// Quyền của các server action Keyword Research: Viewer (hoặc chưa đăng nhập) bị chặn dù gọi thẳng.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ role: 'viewer' as 'viewer' | 'admin' | null }))
const writes = vi.hoisted(() => ({ n: 0 }))

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }))
vi.mock('@/lib/users/session', () => ({
  requireAdmin: async () => (state.role === 'admin'
    ? { ok: true, me: { userId: 'u1', email: 'a@x', role: 'admin', status: 'active', mustChangePassword: false } }
    : { ok: false, error: 'Không có quyền thực hiện thao tác này' }),
  getSessionProfile: async () => (state.role ? { userId: 'u1', email: 'a@x', role: state.role, status: 'active', mustChangePassword: false } : null),
}))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => { writes.n++; throw new Error('không được chạm DB khi bị từ chối quyền') } }))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => { throw new Error('không dùng') }, supabaseConfigured: () => true }))
vi.mock('@/lib/users/admin-api', () => ({ writeAuditLog: async () => undefined }))

import { openKwpRun, runKeywordResearch } from '../../app/(dashboard)/keywords/kwp-actions'
import { deleteKwpApiKey, saveKwpApiKey, saveKwpDailyLimit, testKwpKey } from '../../app/(dashboard)/settings/kwp/actions'

beforeEach(() => { writes.n = 0 })

describe('quyền của server action Keyword Research', () => {
  it.each(['viewer', null] as const)('%s bị chặn ở mọi thao tác quản trị và chạy nghiên cứu', async role => {
    state.role = role
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    expect(await saveKwpApiKey('kwp_live_abcdefgh')).toHaveProperty('error')
    expect(await testKwpKey('kwp_live_abcdefgh')).toHaveProperty('error')
    expect(await deleteKwpApiKey()).toHaveProperty('error')
    expect(await saveKwpDailyLimit(100)).toHaveProperty('error')
    expect(await runKeywordResearch({ kind: 'ideas', text: 'seo', limit: 50 })).toMatchObject({ ok: false })
    expect(writes.n).toBe(0)
    expect(fetchSpy).not.toHaveBeenCalled()
    fetchSpy.mockRestore()
  })

  it('Admin: giới hạn ngày không hợp lệ bị từ chối trước khi chạm DB', async () => {
    state.role = 'admin'
    for (const bad of [-1, 1001, 1.5, Number.NaN]) expect(await saveKwpDailyLimit(bad)).toHaveProperty('error')
    expect(writes.n).toBe(0)
  })

  it('Admin: key trống hoặc có khoảng trắng bị từ chối trước khi gọi mạng', async () => {
    state.role = 'admin'
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    expect(await saveKwpApiKey('  ')).toHaveProperty('error')
    expect(await testKwpKey('có khoảng trắng')).toHaveProperty('error')
    expect(fetchSpy).not.toHaveBeenCalled()
    fetchSpy.mockRestore()
  })

  it('Admin: key hợp lệ nhưng gói Trial không có API thì không được lưu và không chạm DB', async () => {
    state.role = 'admin'
    const trial = { ok: true, data: { plan: 'Trial', apiIncluded: false, limit: 0, used: 0, remaining: 0 } }
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify(trial), { status: 200 }))
    const saved = await saveKwpApiKey('kwp_live_abcdefgh')
    expect(saved.error).toContain('không có API')
    expect(saved.error).not.toContain('kwp_live')
    expect(saved.ok).toBeUndefined()
    expect(await testKwpKey('kwp_live_abcdefgh')).toHaveProperty('error')
    expect(writes.n).toBe(0)
    fetchSpy.mockRestore()
  })

  it('Admin: đầu vào nghiên cứu sai bị từ chối trước khi chạm DB', async () => {
    state.role = 'admin'
    expect(await runKeywordResearch({ kind: 'volume', text: '', limit: 0 })).toMatchObject({ ok: false })
    expect(await runKeywordResearch({ kind: 'x', text: 'a', limit: 0 })).toMatchObject({ ok: false })
    expect(writes.n).toBe(0)
  })

  it('openKwpRun: chưa đăng nhập bị chặn; mã sai định dạng bị từ chối', async () => {
    state.role = null
    expect(await openKwpRun('00000000-0000-0000-0000-000000000000')).toHaveProperty('error')
    state.role = 'viewer'
    expect(await openKwpRun('không-phải-uuid')).toHaveProperty('error')
  })
})
