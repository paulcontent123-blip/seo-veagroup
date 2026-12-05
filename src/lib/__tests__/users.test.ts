import { describe, expect, it } from 'vitest'
import { parseRows } from '../users/parse-rows'
import { MIN_PASSWORD_LENGTH, validatePassword } from '../users/password'
import { changeBlockedReason, wouldRemoveLastAdmin, type Member } from '../users/rules'

describe('validatePassword', () => {
  it('từ chối mật khẩu ngắn', () => {
    expect(validatePassword('Abc!2345', 'a@veagroup.com')).toMatch(/ít nhất/)
    expect(validatePassword('x'.repeat(MIN_PASSWORD_LENGTH - 1), 'a@b.com')).not.toBeNull()
  })
  it('từ chối mật khẩu phổ biến, kể cả khi đủ dài và khác hoa thường', () => {
    expect(validatePassword('1234567890', 'a@b.com')).toMatch(/phổ biến/)
    expect(validatePassword('Password123', 'a@b.com')).toMatch(/phổ biến/)
    expect(validatePassword('VEAGROUP123', 'a@b.com')).toMatch(/phổ biến/)
  })
  it('từ chối 123456 (ngắn và phổ biến)', () => {
    expect(validatePassword('123456', 'ten@example.com')).not.toBeNull()
  })
  it('từ chối ký tự lặp, trùng hoặc chứa email', () => {
    expect(validatePassword('aaaaaaaaaaaa', 'x@y.com')).toMatch(/lặp/)
    expect(validatePassword('nguyenvana@veagroup.com', 'nguyenvana@veagroup.com')).toMatch(/email/)
    expect(validatePassword('Xnguyenvana99!', 'nguyenvana@veagroup.com')).toMatch(/email/)
  })
  it('cho phép local-part ngắn xuất hiện (tránh chặn nhầm)', () => {
    expect(validatePassword('ab-Correct-Horse-9', 'ab@veagroup.com')).toBeNull()
  })
  it('chấp nhận mật khẩu tốt', () => {
    expect(validatePassword('Correct-Horse-Battery-9', 'a@veagroup.com')).toBeNull()
  })
  it('từ chối mật khẩu quá dài (giới hạn bcrypt 72 byte)', () => {
    expect(validatePassword('Aa1!' + 'x'.repeat(80), 'a@b.com')).toMatch(/quá dài/)
  })
})

describe('parseRows', () => {
  const good = 'Correct-Horse-Battery-9'
  it('chế độ từng dòng: email, mật khẩu', () => {
    const r = parseRows(`A@veagroup.com, ${good}\nb@veagroup.com;${good}x\n\n`)
    expect(r.errors).toEqual([])
    expect(r.rows.map(x => x.email)).toEqual(['a@veagroup.com', 'b@veagroup.com'])
    expect(r.rows[1].password).toBe(good + 'x')
  })
  it('báo lỗi từng dòng, dòng hợp lệ vẫn được giữ', () => {
    const r = parseRows(`ok@veagroup.com, ${good}\nsai-email, ${good}\nyeu@veagroup.com, 123456\nthieu@veagroup.com`)
    expect(r.rows).toHaveLength(1)
    expect(r.errors.map(e => e.line)).toEqual([2, 3, 4])
    expect(r.errors[0].reason).toMatch(/định dạng/)
    expect(r.errors[1].reason).toMatch(/ít nhất|phổ biến/)
    expect(r.errors[2].reason).toMatch(/Thiếu mật khẩu/)
  })
  it('loại email lặp (không phân biệt hoa thường)', () => {
    const r = parseRows(`a@veagroup.com, ${good}\nA@VEAGROUP.COM, ${good}`)
    expect(r.rows).toHaveLength(1)
    expect(r.errors[0].reason).toMatch(/lặp/)
  })
  it('chế độ mật khẩu chung: tách email bằng dấu phẩy, xuống dòng, khoảng trắng', () => {
    const r = parseRows('a@veagroup.com, b@veagroup.com\nc@veagroup.com d@veagroup.com', good)
    expect(r.rows.map(x => x.email)).toEqual(['a@veagroup.com', 'b@veagroup.com', 'c@veagroup.com', 'd@veagroup.com'])
    expect(new Set(r.rows.map(x => x.password))).toEqual(new Set([good]))
  })
  it('mật khẩu chung yếu thì mọi dòng đều bị từ chối', () => {
    const r = parseRows('a@veagroup.com b@veagroup.com', '123456')
    expect(r.rows).toHaveLength(0)
    expect(r.errors).toHaveLength(2)
  })
})

describe('rules: Admin cuối', () => {
  const A = (id: string, role: Member['role'] = 'admin', status: Member['status'] = 'active'): Member => ({ id, role, status })
  it('chặn hạ hoặc khóa Admin duy nhất', () => {
    const ms = [A('1'), A('2', 'viewer')]
    expect(wouldRemoveLastAdmin(ms, '1', { role: 'viewer' })).toBe(true)
    expect(wouldRemoveLastAdmin(ms, '1', { status: 'disabled' })).toBe(true)
  })
  it('cho phép khi còn Admin hoạt động khác', () => {
    const ms = [A('1'), A('2')]
    expect(wouldRemoveLastAdmin(ms, '1', { role: 'viewer' })).toBe(false)
  })
  it('Admin đã bị khóa không được tính là "còn Admin"', () => {
    const ms = [A('1'), A('2', 'admin', 'disabled')]
    expect(wouldRemoveLastAdmin(ms, '1', { role: 'viewer' })).toBe(true)
  })
  it('đổi người không phải Admin thì luôn được', () => {
    expect(wouldRemoveLastAdmin([A('1'), A('2', 'viewer')], '2', { status: 'disabled' })).toBe(false)
  })
  it('Admin không tự vô hiệu hóa mình, dù còn Admin khác', () => {
    expect(changeBlockedReason([A('1'), A('2')], '1', '1', { status: 'disabled' })).toMatch(/tự vô hiệu hóa/)
    expect(changeBlockedReason([A('1'), A('2')], '1', '2', { status: 'disabled' })).toBeNull()
  })
})

import { provisionUser } from '../users/provision'

describe('provisionUser', () => {
  type Call = string
  function fakeClient(opts: { createError?: string; upsertError?: string } = {}) {
    const calls: Call[] = []
    const sb = {
      from: (t: string) => ({
        upsert: async (row: { email: string; role: string; must_change_password: boolean }) => {
          calls.push(`upsert:${t}:${row.email}:${row.role}:${row.must_change_password}`)
          return { error: opts.upsertError ? { message: opts.upsertError } : null }
        },
        delete: () => ({ eq: async (_c: string, v: string) => { calls.push(`delete:${t}:${v}`); return { error: null } } }),
      }),
      auth: { admin: { createUser: async () => {
        calls.push('createUser')
        return opts.createError ? { data: { user: null }, error: { message: opts.createError } } : { data: { user: { id: 'u1' } }, error: null }
      } } },
    }
    return { sb: sb as unknown as Parameters<typeof provisionUser>[0], calls }
  }

  it('ghi dòng chờ TRƯỚC khi tạo user, chuẩn hóa email, buộc đổi mật khẩu', async () => {
    const { sb, calls } = fakeClient()
    expect(await provisionUser(sb, '  Admin@VeaGroup.com ', 'pw', 'admin')).toEqual({ id: 'u1' })
    expect(calls[0]).toBe('upsert:pending_users:admin@veagroup.com:admin:true')
    expect(calls[1]).toBe('createUser')
  })
  it('tạo thất bại: dọn dòng chờ và báo lỗi; email trùng báo rõ', async () => {
    const { sb, calls } = fakeClient({ createError: 'A user with this email address has already been registered' })
    expect(await provisionUser(sb, 'a@veagroup.com', 'pw', 'viewer')).toEqual({ error: 'Email đã tồn tại' })
    expect(calls).toContain('delete:pending_users:a@veagroup.com')
  })
  it('không ghi được dòng chờ thì không gọi createUser', async () => {
    const { sb, calls } = fakeClient({ upsertError: 'boom' })
    const r = await provisionUser(sb, 'a@veagroup.com', 'pw', 'viewer')
    expect('error' in r).toBe(true)
    expect(calls).not.toContain('createUser')
  })
})
