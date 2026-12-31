import { beforeEach, describe, expect, it, vi } from 'vitest'

const ME = 'abcdef12-3456-4abc-8def-abcdefabcdef'
const OTHER = 'fedcba98-7654-4cba-9fed-fedcbafedcba'
const PASSWORD = 'Correct-Horse-Battery-9'

const h = vi.hoisted(() => ({
  setAuthPassword: vi.fn(async () => ({})),
  setAuthBan: vi.fn(async () => ({})),
  writeAudit: vi.fn(async () => undefined),
  eq: vi.fn(),
}))

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }))
vi.mock('@/lib/users/session', () => ({ requireAdmin: async () => ({ ok: true, me: { userId: ME } }) }))
vi.mock('@/lib/users/admin-api', () => ({
  createAuthUser: vi.fn(),
  setAuthPassword: h.setAuthPassword,
  setAuthBan: h.setAuthBan,
  writeAudit: h.writeAudit,
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: () => ({
      select: () => ({ eq: (...a: unknown[]) => { h.eq(...a); return { maybeSingle: async () => ({ data: { email: 'b@veagroup.com' } }) } } }),
      update: () => ({ eq: (...a: unknown[]) => { h.eq(...a); return { select: async () => ({ data: [{ id: OTHER }], error: null }) } } }),
    }),
  }),
}))

import { resetPassword, setRole, setStatus } from '@/app/(dashboard)/settings/users/actions'

const form = (userId: string) => {
  const fd = new FormData()
  fd.set('userId', userId)
  fd.set('password', PASSWORD)
  return fd
}
const mixed = (s: string) => [...s].map((c, i) => (i % 2 ? c.toUpperCase() : c)).join('')

beforeEach(() => vi.clearAllMocks())

describe('resetPassword với mã của chính mình', () => {
  it.each([ME, ME.toUpperCase(), mixed(ME)])('từ chối %s và không đổi mật khẩu', async id => {
    const res = await resetPassword(null, form(id))
    expect(res?.error).toMatch(/Đổi mật khẩu/)
    expect(h.setAuthPassword).not.toHaveBeenCalled()
    expect(h.writeAudit).not.toHaveBeenCalled()
  })
})

describe('mã người khác viết hoa', () => {
  it.each([OTHER.toUpperCase(), mixed(OTHER)])('vẫn đặt lại được, dùng mã chữ thường: %s', async id => {
    expect(await resetPassword(null, form(id))).toEqual({ ok: true })
    expect(h.eq).toHaveBeenCalledWith('id', OTHER)
    expect(h.setAuthPassword).toHaveBeenCalledWith(OTHER, PASSWORD)
    expect(h.writeAudit).toHaveBeenCalledWith(ME, 'user.reset_password', OTHER, { email: 'b@veagroup.com' })
  })

  it('setRole và setStatus cũng dùng mã chữ thường', async () => {
    expect(await setRole(OTHER.toUpperCase(), 'viewer')).toEqual({ ok: true })
    expect(await setStatus(OTHER.toUpperCase(), 'disabled')).toEqual({ ok: true })
    expect(h.eq.mock.calls).toEqual([['id', OTHER], ['id', OTHER]])
    expect(h.setAuthBan).toHaveBeenCalledWith(OTHER, true)
  })
})
