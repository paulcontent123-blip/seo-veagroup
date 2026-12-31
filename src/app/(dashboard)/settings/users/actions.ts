'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { createAuthUser, setAuthBan, setAuthPassword, writeAudit } from '@/lib/users/admin-api'
import { parseRows } from '@/lib/users/parse-rows'
import { validatePassword } from '@/lib/users/password'
import { requireAdmin } from '@/lib/users/session'

export interface CreateResult { email: string; ok: boolean; error?: string }
export type CreateState = { error?: string; results?: CreateResult[] } | null
export type SimpleState = { error?: string; ok?: boolean } | null

const roleSchema = z.enum(['viewer', 'admin'])
// Database so uuid không phân biệt hoa thường còn JS thì có, nên đưa về chữ thường trước khi dùng.
const idSchema = z.uuid().transform(s => s.toLowerCase())

export async function createUsers(_prev: CreateState, fd: FormData): Promise<CreateState> {
  const g = await requireAdmin()
  if (!g.ok) return { error: g.error }
  const role = roleSchema.safeParse(fd.get('role'))
  if (!role.success) return { error: 'Vai trò không hợp lệ' }
  const text = String(fd.get('text') ?? '')
  if (text.length > 20_000) return { error: 'Danh sách quá dài' }
  const shared = String(fd.get('sharedPassword') ?? '')

  const { rows, errors } = parseRows(text, shared)
  if (!rows.length && !errors.length) return { error: 'Chưa nhập email nào' }

  const results: CreateResult[] = errors.map(e => ({ email: e.email, ok: false, error: `Dòng ${e.line}: ${e.reason}` }))
  for (const r of rows) {
    const out = await createAuthUser(r.email, r.password, role.data)
    if ('error' in out) { results.push({ email: r.email, ok: false, error: out.error }); continue }
    await writeAudit(g.me.userId, 'user.create', out.id, { email: r.email, role: role.data })
    results.push({ email: r.email, ok: true })
  }
  revalidatePath('/settings/users')
  return { results }
}

export async function resetPassword(_prev: SimpleState, fd: FormData): Promise<SimpleState> {
  const g = await requireAdmin()
  if (!g.ok) return { error: g.error }
  const id = idSchema.safeParse(fd.get('userId'))
  if (!id.success) return { error: 'Tài khoản không hợp lệ' }
  if (id.data === g.me.userId) return { error: 'Hãy đổi mật khẩu của chính bạn ở trang "Đổi mật khẩu"' }
  const password = String(fd.get('password') ?? '')

  const sb = await createClient()
  const { data: target } = await sb.from('profiles').select('email').eq('id', id.data).maybeSingle()
  if (!target) return { error: 'Không tìm thấy tài khoản' }
  const bad = validatePassword(password, target.email)
  if (bad) return { error: bad }

  const res = await setAuthPassword(id.data, password)
  if (res.error) return { error: res.error }
  await writeAudit(g.me.userId, 'user.reset_password', id.data, { email: target.email })
  revalidatePath('/settings/users')
  return { ok: true }
}

async function changeProfile(userId: unknown, patch: { role: 'viewer' | 'admin' } | { status: 'active' | 'disabled' }): Promise<SimpleState> {
  const g = await requireAdmin()
  if (!g.ok) return { error: g.error }
  const id = idSchema.safeParse(userId)
  if (!id.success) return { error: 'Tài khoản không hợp lệ' }

  // Phiên của chính Admin: RLS và trigger DB (Admin cuối, tự khóa) là chốt chặn thật.
  const sb = await createClient()
  const { data, error } = await sb.from('profiles').update(patch).eq('id', id.data).select('id')
  if (error) return { error: error.message }
  if (!data?.length) return { error: 'Không cập nhật được (không có quyền hoặc không tìm thấy)' }

  if ('status' in patch) {
    const ban = await setAuthBan(id.data, patch.status === 'disabled')
    if (ban.error) return { error: `Đã đổi trạng thái nhưng chưa chặn được đăng nhập: ${ban.error}` }
  }
  revalidatePath('/settings/users')
  return { ok: true }
}

export async function setRole(userId: string, role: string): Promise<SimpleState> {
  const r = roleSchema.safeParse(role)
  if (!r.success) return { error: 'Vai trò không hợp lệ' }
  return changeProfile(userId, { role: r.data })
}

export async function setStatus(userId: string, status: string): Promise<SimpleState> {
  const s = z.enum(['active', 'disabled']).safeParse(status)
  if (!s.success) return { error: 'Trạng thái không hợp lệ' }
  return changeProfile(userId, { status: s.data })
}
