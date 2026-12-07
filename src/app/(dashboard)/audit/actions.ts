'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { DEMO_SITE, runScan } from '@/lib/seo/store'
import { writeAuditLog } from '@/lib/users/admin-api'
import { requireAdmin } from '@/lib/users/session'

export type AuditState = { error?: string; ok?: string } | null

/** Quét một site: chỉ site mẫu hoặc domain có trong bảng domains (không nhận địa chỉ tùy ý). */
export async function scanSite(_prev: AuditState, fd: FormData): Promise<AuditState> {
  const g = await requireAdmin()
  if (!g.ok) return { error: g.error }
  const site = String(fd.get('site') ?? '')
  const sb = await createClient()
  if (site !== DEMO_SITE) {
    const { data } = await sb.from('domains').select('hostname').eq('hostname', site).eq('status', 'active').maybeSingle()
    if (!data) return { error: 'Domain không hợp lệ' }
  }
  const out = await runScan(sb, site, g.me.userId)
  await writeAuditLog(g.me.userId, 'seo.scan', 'site', site, 'error' in out ? { error: out.error } : { pages: out.pages })
  revalidatePath('/audit'); revalidatePath(`/audit/${site}`)
  return 'error' in out ? { error: out.error } : { ok: `Đã quét ${out.pages} trang` }
}

const applySchema = z.object({
  path: z.string().regex(/^\/demo-site(\/[a-z0-9-]+)?$/, 'Đường dẫn không hợp lệ'),
  field: z.enum(['title', 'description']),
  value: z.string().trim().min(1, 'Nội dung trống').regex(/^[^<>]*$/, 'Chỉ dùng văn bản thuần, không có < >'),
  original: z.string().max(1000).optional(),
})
const MAX = { title: 70, description: 170 } as const

/** Áp dụng ghi đè cho site mẫu (RLS: chỉ Admin; DB kiểm độ dài và ký tự). */
export async function applyOverride(_prev: AuditState, fd: FormData): Promise<AuditState> {
  const g = await requireAdmin()
  if (!g.ok) return { error: g.error }
  const p = applySchema.safeParse(Object.fromEntries(fd))
  if (!p.success) return { error: p.error.issues[0].message }
  const { path, field, value, original } = p.data
  if (value.length > MAX[field]) return { error: `Tối đa ${MAX[field]} ký tự (đang ${value.length})` }

  const sb = await createClient()
  // Một bản đang áp dụng cho mỗi (trang, trường): đóng bản cũ trước, giữ "original" là giá trị gốc thật của web.
  const { data: prev } = await sb.from('seo_overrides').update({ status: 'reverted', reverted_at: new Date().toISOString() })
    .eq('site', DEMO_SITE).eq('path', path).eq('field', field).eq('status', 'applied').select('original')
  const { data, error } = await sb.from('seo_overrides').insert({
    site: DEMO_SITE, path, field, value, original: prev?.length ? prev[0].original : original || null, applied_by: g.me.userId,
  }).select('id').single()
  if (error || !data) return { error: error?.message ?? 'Không áp dụng được' }
  await writeAuditLog(g.me.userId, 'seo.apply', 'override', data.id, { path, field, value })
  revalidatePath('/audit/demo')
  return { ok: 'Đã áp dụng. Mở trang mẫu để xem, rồi bấm Quét lại.' }
}

export async function revertOverride(_prev: AuditState, fd: FormData): Promise<AuditState> {
  const g = await requireAdmin()
  if (!g.ok) return { error: g.error }
  const id = z.uuid().safeParse(fd.get('id'))
  if (!id.success) return { error: 'Bản ghi không hợp lệ' }
  const sb = await createClient()
  const { data, error } = await sb.from('seo_overrides').update({ status: 'reverted', reverted_at: new Date().toISOString() })
    .eq('id', id.data).eq('status', 'applied').select('path, field')
  if (error) return { error: error.message }
  if (!data?.length) return { error: 'Bản này đã được hoàn tác' }
  await writeAuditLog(g.me.userId, 'seo.revert', 'override', id.data, data[0])
  revalidatePath('/audit/demo')
  return { ok: 'Đã hoàn tác về giá trị gốc' }
}
