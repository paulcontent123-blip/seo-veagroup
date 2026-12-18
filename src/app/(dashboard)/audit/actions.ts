'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { autoFixes } from '@/lib/seo/auto'
import { FIX_VALUE, fixFieldOf, isFixableSite, pathAllowed } from '@/lib/seo/fixes'
import { findIssues } from '@/lib/seo/rules'
import { checkInstalled, pushRevalidate } from '@/lib/seo/site-link'
import { DEMO_SITE, loadAudit, runScan } from '@/lib/seo/store'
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
  const out = site === DEMO_SITE ? await scanDemo(g.me.userId) : await runScan(sb, site, g.me.userId)
  await writeAuditLog(g.me.userId, 'seo.scan', 'site', site, 'error' in out ? { error: out.error } : { pages: out.pages })
  revalidatePath('/audit'); revalidatePath(`/audit/${site}`)
  if ('error' in out) return { error: out.error }
  return { ok: `Đã quét ${out.pages} trang${'fixed' in out && out.fixed ? `, tự sửa ${out.fixed} lỗi` : ''}` }
}

const applySchema = z.object({
  site: z.string().max(80).default(DEMO_SITE),
  path: z.string().regex(/^\/[A-Za-z0-9/._~%-]{0,200}$/, 'Đường dẫn không hợp lệ'),
  field: z.enum(['title', 'description']),
  value: z.string().trim().min(1, 'Nội dung trống').regex(/^[^<>]*$/, 'Chỉ dùng văn bản thuần, không có < >'),
  original: z.string().max(1000).optional(),
})
const MAX = { title: 70, description: 170 } as const

/** Chỉ web nằm trong FIXABLE_SITES và đường dẫn đúng dạng của web đó mới được sửa. */
const checkTarget = (site: string, path: string): string | null =>
  !isFixableSite(site) ? 'Web này chưa được bật sửa từ dashboard' : !pathAllowed(site, path) ? 'Đường dẫn không hợp lệ' : null

/** Áp dụng ghi đè cho một web được phép (RLS: chỉ Admin; DB kiểm độ dài và ký tự). */
export async function applyOverride(_prev: AuditState, fd: FormData): Promise<AuditState> {
  const g = await requireAdmin()
  if (!g.ok) return { error: g.error }
  const p = applySchema.safeParse(Object.fromEntries(fd))
  if (!p.success) return { error: p.error.issues[0].message }
  const { site, path, field, value, original } = p.data
  const bad = checkTarget(site, path)
  if (bad) return { error: bad }
  if (value.length > MAX[field]) return { error: `Tối đa ${MAX[field]} ký tự (đang ${value.length})` }

  return save(g.me.userId, site, path, field, value, original || null)
}

const fixSchema = z.object({ site: applySchema.shape.site, path: applySchema.shape.path, code: z.string().max(40), original: z.string().max(1000).optional() })

/** Sửa một lỗi index bằng một lần bấm: máy chủ tự quyết giá trị theo loại lỗi, không nhận giá trị từ trình duyệt. */
export async function applyFix(_prev: AuditState, fd: FormData): Promise<AuditState> {
  const g = await requireAdmin()
  if (!g.ok) return { error: g.error }
  const p = fixSchema.safeParse(Object.fromEntries(fd))
  if (!p.success) return { error: p.error.issues[0].message }
  const field = fixFieldOf(p.data.code)
  if (!field) return { error: 'Lỗi này không sửa được tự động' }
  const bad = checkTarget(p.data.site, p.data.path)
  if (bad) return { error: bad }
  return save(g.me.userId, p.data.site, p.data.path, field, FIX_VALUE[field], p.data.original || null)
}

/** Một bản đang áp dụng cho mỗi (trang, trường): đóng bản cũ, giữ "original" là giá trị gốc thật của web, rồi quét lại. */
async function save(userId: string, site: string, path: string, field: string, value: string, original: string | null): Promise<AuditState> {
  const sb = await createClient()
  const { data: prev } = await sb.from('seo_overrides').update({ status: 'reverted', reverted_at: new Date().toISOString() })
    .eq('site', site).eq('path', path).eq('field', field).eq('status', 'applied').select('original')
  const { data, error } = await sb.from('seo_overrides').insert({
    site, path, field, value, original: prev?.length ? prev[0].original : original, applied_by: userId,
  }).select('id').single()
  if (error || !data) {
    return { error: /check constraint/i.test(error?.message ?? '') ? 'Database chưa nhận loại sửa này. Cần chạy file SQL 20261215000001_seo_fixes.sql.' : error?.message ?? 'Không áp dụng được' }
  }
  await writeAuditLog(userId, 'seo.apply', 'override', data.id, { site, path, field, value })
  await pushRevalidate(site, path)   // web thật dựng sẵn trang: báo làm mới ngay để quét lại thấy bản mới
  return rescan(site, userId, 'Đã sửa')
}

/** Quét lại để xác nhận web đã đổi thật. Web thật có thể mất tới 1 phút mới thấy sửa đổi (web nhớ tạm), nên nhắc bấm Quét lại nếu lỗi còn. */
async function rescan(site: string, userId: string, done: string): Promise<AuditState> {
  const out = site === DEMO_SITE ? await scanDemo(userId) : await runScan(await createClient(), site, userId)
  revalidatePath(`/audit/${site}`); revalidatePath('/audit')
  if ('error' in out) return { ok: `${done}. Chưa quét lại được (${out.error}), hãy bấm Quét lại.` }
  const fixed = 'fixed' in out ? out.fixed : 0
  return { ok: `${done} và đã quét lại${fixed ? `, tự sửa thêm ${fixed} lỗi` : ''}.${site === DEMO_SITE ? '' : ' Web thật nhớ tạm tối đa 1 phút; nếu lỗi còn, đợi chút rồi bấm Quét lại.'}` }
}

const AUTO_KEY = 'seo_auto_fix_demo'

/** Quét web giả; nếu đang bật Tự sửa thì áp các lỗi an toàn rồi quét lại. Bản do máy sửa có applied_by để trống. */
async function scanDemo(userId: string): Promise<{ pages: number; fixed: number } | { error: string }> {
  const sb = await createClient()
  const first = await runScan(sb, DEMO_SITE, userId)
  if ('error' in first) return first
  const { data: setting } = await sb.from('app_settings').select('value').eq('key', AUTO_KEY).maybeSingle()
  const enabledAt = (setting?.value as { enabledAt?: string | null } | undefined)?.enabledAt
  if (!enabledAt) return { ...first, fixed: 0 }

  const [{ rows, siteChecks }, history] = await Promise.all([
    loadAudit(sb, DEMO_SITE),
    sb.from('seo_overrides').select('path, field, status, reverted_at').eq('site', DEMO_SITE),
  ])
  if (history.error) return { error: history.error.message }
  const fixes = autoFixes(findIssues(rows.map(r => r.page), siteChecks.get(DEMO_SITE)), history.data ?? [], enabledAt)
  let fixed = 0
  for (const f of fixes) {
    const { data } = await sb.from('seo_overrides').insert({ site: DEMO_SITE, ...f, applied_by: null }).select('id').single()
    if (!data) continue
    fixed++
    await writeAuditLog(userId, 'seo.auto', 'override', data.id, { ...f })
  }
  if (!fixed) return { ...first, fixed }
  const again = await runScan(sb, DEMO_SITE, userId)
  return 'error' in again ? again : { ...again, fixed }
}

/** Bật / tắt Tự sửa cho web giả. Bật là quét và sửa luôn. */
export async function setAutoFix(_prev: AuditState, fd: FormData): Promise<AuditState> {
  const g = await requireAdmin()
  if (!g.ok) return { error: g.error }
  const on = fd.get('on') === '1'
  const sb = await createClient()
  const { error } = await sb.from('app_settings').upsert({ key: AUTO_KEY, value: { enabledAt: on ? new Date().toISOString() : null } }, { onConflict: 'key' })
  if (error) return { error: error.message }
  await writeAuditLog(g.me.userId, 'seo.auto_setting', 'site', DEMO_SITE, { on })
  if (on) return rescan(DEMO_SITE, g.me.userId, 'Đã bật Tự sửa')
  revalidatePath('/audit/demo')
  return { ok: 'Đã tắt Tự sửa. Những gì đã sửa vẫn giữ, muốn bỏ thì bấm Hoàn tác.' }
}

export async function revertOverride(_prev: AuditState, fd: FormData): Promise<AuditState> {
  const g = await requireAdmin()
  if (!g.ok) return { error: g.error }
  const id = z.uuid().safeParse(fd.get('id'))
  if (!id.success) return { error: 'Bản ghi không hợp lệ' }
  const sb = await createClient()
  const { data, error } = await sb.from('seo_overrides').update({ status: 'reverted', reverted_at: new Date().toISOString() })
    .eq('id', id.data).eq('status', 'applied').select('site, path, field')
  if (error) return { error: error.message }
  if (!data?.length) return { error: 'Bản này đã được hoàn tác' }
  await writeAuditLog(g.me.userId, 'seo.revert', 'override', id.data, data[0])
  await pushRevalidate(String(data[0].site), String(data[0].path))
  return rescan(String(data[0].site), g.me.userId, 'Đã hoàn tác về giá trị gốc')
}

/** Kiểm tra web đã cài gói nhận sửa đổi chưa (đọc header x-seo-crm trên trang chủ). */
export async function checkInstall(_prev: AuditState, fd: FormData): Promise<AuditState> {
  const g = await requireAdmin()
  if (!g.ok) return { error: g.error }
  const site = String(fd.get('site') ?? '')
  if (!isFixableSite(site) || site === DEMO_SITE) return { error: 'Web này chưa được bật sửa từ dashboard' }
  const r = await checkInstalled(site)
  if (r === null) return { error: 'Không kết nối được tới web, thử lại sau' }
  return r ? { ok: 'Web đã cài gói nhận sửa đổi' } : { error: 'Web chưa cài gói (không thấy header x-seo-crm). Cần build và upload bản mới lên máy chủ.' }
}
