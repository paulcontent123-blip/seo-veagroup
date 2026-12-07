'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { normalizeGscUrl, normalizeHostname } from '@/lib/domains/validate'
import { createClient } from '@/lib/supabase/server'
import { writeAuditLog } from '@/lib/users/admin-api'
import { requireAdmin } from '@/lib/users/session'

export type DomainState = { error?: string; ok?: string } | null

const fields = z.object({
  displayName: z.string().trim().min(1, 'Chưa nhập tên hiển thị').max(80, 'Tên tối đa 80 ký tự'),
  groupId: z.uuid('Chưa chọn nhóm'),
  gsc: z.string().max(300).default(''),
})

// Ghi bằng phiên của Admin: RLS (domains_admin_write) là chốt chặn thật.
export async function addDomain(_prev: DomainState, fd: FormData): Promise<DomainState> {
  const g = await requireAdmin()
  if (!g.ok) return { error: g.error }
  const host = normalizeHostname(String(fd.get('hostname') ?? ''))
  if ('error' in host) return host
  const f = fields.safeParse(Object.fromEntries(fd))
  if (!f.success) return { error: f.error.issues[0].message }
  const gsc = normalizeGscUrl(f.data.gsc, host.value)
  if ('error' in gsc) return gsc

  const sb = await createClient()
  const { data, error } = await sb.from('domains')
    .insert({ hostname: host.value, display_name: f.data.displayName, group_id: f.data.groupId, gsc_site_url: gsc.value })
    .select('id').single()
  if (error) return { error: error.code === '23505' ? `${host.value} đã có trong danh sách (có thể đang lưu trữ)` : error.message }

  await writeAuditLog(g.me.userId, 'domain.create', 'domain', data.id, { hostname: host.value })
  revalidatePath('/', 'layout')
  return { ok: `Đã thêm ${host.value}. Bấm Sync để kiểm tra web, hoặc vào SEO Audit để quét.` }
}

const overrideValue = { auto: null, yes: true, no: false } as const

export async function updateDomain(_prev: DomainState, fd: FormData): Promise<DomainState> {
  const g = await requireAdmin()
  if (!g.ok) return { error: g.error }
  const id = z.uuid().safeParse(fd.get('id'))
  if (!id.success) return { error: 'Domain không hợp lệ' }
  const f = fields.safeParse(Object.fromEntries(fd))
  if (!f.success) return { error: f.error.issues[0].message }
  const override = z.enum(['auto', 'yes', 'no']).safeParse(fd.get('deployed'))
  if (!override.success) return { error: 'Trạng thái không hợp lệ' }

  const sb = await createClient()
  const { data: cur } = await sb.from('domains').select('hostname').eq('id', id.data).maybeSingle()
  if (!cur) return { error: 'Không tìm thấy domain' }
  const gsc = normalizeGscUrl(f.data.gsc, cur.hostname)
  if ('error' in gsc) return gsc

  const patch = { display_name: f.data.displayName, group_id: f.data.groupId, gsc_site_url: gsc.value, deployed_override: overrideValue[override.data] }
  const { data, error } = await sb.from('domains').update(patch).eq('id', id.data).select('id')
  if (error) return { error: error.message }
  if (!data?.length) return { error: 'Không cập nhật được (không có quyền)' }

  await writeAuditLog(g.me.userId, 'domain.update', 'domain', id.data, patch)
  revalidatePath('/', 'layout')
  return { ok: `Đã lưu ${cur.hostname}` }
}

/** Lưu trữ: ẩn khỏi mọi trang và job, giữ nguyên dữ liệu. Không có thao tác xóa. */
export async function setDomainStatus(id: string, status: string): Promise<DomainState> {
  const g = await requireAdmin()
  if (!g.ok) return { error: g.error }
  const ok = z.object({ id: z.uuid(), status: z.enum(['active', 'archived']) }).safeParse({ id, status })
  if (!ok.success) return { error: 'Yêu cầu không hợp lệ' }

  const sb = await createClient()
  const { data, error } = await sb.from('domains').update({ status: ok.data.status }).eq('id', ok.data.id).select('hostname')
  if (error) return { error: error.message }
  if (!data?.length) return { error: 'Không cập nhật được (không có quyền hoặc không tìm thấy)' }

  await writeAuditLog(g.me.userId, `domain.${ok.data.status === 'archived' ? 'archive' : 'restore'}`, 'domain', ok.data.id, { hostname: data[0].hostname })
  revalidatePath('/', 'layout')
  return { ok: `${ok.data.status === 'archived' ? 'Đã lưu trữ' : 'Đã khôi phục'} ${data[0].hostname}` }
}

/** Đánh dấu tay trạng thái deploy, hoặc trả về tự động phát hiện. */
export async function setDeployed(id: string, value: string): Promise<DomainState> {
  const g = await requireAdmin()
  if (!g.ok) return { error: g.error }
  const ok = z.object({ id: z.uuid(), value: z.enum(['auto', 'yes', 'no']) }).safeParse({ id, value })
  if (!ok.success) return { error: 'Yêu cầu không hợp lệ' }

  const sb = await createClient()
  const { data, error } = await sb.from('domains').update({ deployed_override: overrideValue[ok.data.value] }).eq('id', ok.data.id).select('hostname')
  if (error) return { error: error.message }
  if (!data?.length) return { error: 'Không cập nhật được (không có quyền hoặc không tìm thấy)' }

  await writeAuditLog(g.me.userId, 'domain.deployed', 'domain', ok.data.id, { hostname: data[0].hostname, value: ok.data.value })
  revalidatePath('/', 'layout')
  return { ok: ok.data.value === 'auto' ? `${data[0].hostname}: tự động phát hiện` : `${data[0].hostname}: đánh dấu ${ok.data.value === 'yes' ? 'đã live' : 'chưa deploy'}` }
}
