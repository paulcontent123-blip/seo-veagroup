'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { measureSiteNow, speedDeps } from '@/lib/jobs/speed'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { replaceOverride } from '@/lib/seo/apply'
import { autoKeyFor, parseAutoSetting } from '@/lib/seo/autorun'
import { runWithAuto } from '@/lib/seo/autorun-io'
import { planBatch } from '@/lib/seo/batch'
import { FIX_VALUE, fixFieldOf, isFixableSite, pathAllowed } from '@/lib/seo/fixes'
import { findIssues } from '@/lib/seo/rules'
import { checkInstalled, pushMany, pushRevalidate } from '@/lib/seo/site-link'
import { DEMO_SITE, loadAudit } from '@/lib/seo/store'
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
  const out = await runWithAuto(sb, site, g.me.userId)
  await writeAuditLog(g.me.userId, 'seo.scan', 'site', site, 'error' in out ? { error: out.error } : { pages: out.pages })
  revalidatePath('/audit'); revalidatePath(`/audit/${site}`); revalidatePath('/audit/[site]/[code]', 'page'); revalidatePath('/audit/[site]/trang', 'page')
  if ('error' in out) return { error: out.error }
  if (out.reverted) return { error: `Tự sửa đã hoàn tác đợt vừa sửa và tự tắt. ${out.note ?? ''}`.trim() }
  return { ok: `Đã quét ${out.pages} trang${out.fixed ? `, tự sửa ${out.fixed} trang` : ''}${out.note ? `. ${out.note}` : ''}` }
}

/** "Đo ngay" tốc độ cho một web đang hoạt động (035). Chỉ nhận tên web, địa chỉ trang lấy từ lượt quét. */
export async function measureSpeed(_prev: AuditState, fd: FormData): Promise<AuditState> {
  const g = await requireAdmin()
  if (!g.ok) return { error: g.error }
  const site = z.string().min(1).max(80).safeParse(fd.get('site'))
  if (!site.success || site.data === DEMO_SITE) return { error: 'Domain không hợp lệ' }
  const sb = await createClient()
  const { data } = await sb.from('domains').select('hostname').eq('hostname', site.data).eq('status', 'active').maybeSingle()
  if (!data) return { error: 'Domain không hợp lệ' }

  let out: Awaited<ReturnType<typeof measureSiteNow>>
  try {
    // seo_speed chỉ service role ghi được.
    out = await measureSiteNow(site.data, speedDeps(createAdminClient()))
  } catch (e) {
    console.error('[audit/speed]', site.data, e)
    return { error: 'Không đo được tốc độ. Xem log máy chủ.' }
  }
  await writeAuditLog(g.me.userId, 'seo.speed', 'site', site.data, out)
  revalidatePath(`/audit/${site.data}`)

  const notes = [
    out.failed ? `${out.failed} trang lỗi` : '',
    out.skipped ? `bỏ qua ${out.skipped} trang vừa đo` : '',
    out.left ? `còn ${out.left} trang chưa đo, bấm thêm lần nữa` : '',
  ].filter(Boolean).join(', ')
  const detail = [notes, out.reason].filter(Boolean).join('. ')
  if (!out.measured) return { error: detail || 'Chưa đo được trang nào' }
  return { ok: `Đã đo ${out.measured} trang${detail ? `. ${detail}` : ''}` }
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
  const done = await replaceOverride(await createClient(), { site, path, field, value, original, userId })
  if ('error' in done) return { error: done.error }
  await writeAuditLog(userId, 'seo.apply', 'override', done.id, { site, path, field, value })
  await pushRevalidate(site, path)   // web thật dựng sẵn trang: báo làm mới ngay để quét lại thấy bản mới
  return rescan(site, userId, 'Đã sửa')
}

/** Quét lại để xác nhận web đã đổi thật. Web thật có thể mất tới 1 phút mới thấy sửa đổi (web nhớ tạm), nên nhắc bấm Quét lại nếu lỗi còn. */
async function rescan(site: string, userId: string, done: string): Promise<AuditState> {
  const out = await runWithAuto(await createClient(), site, userId)
  revalidatePath(`/audit/${site}`); revalidatePath('/audit'); revalidatePath('/audit/[site]/[code]', 'page'); revalidatePath('/audit/[site]/trang', 'page')
  if ('error' in out && out.unsafe) return { error: `${done}. ${out.error}` }
  if ('error' in out) return { ok: `${done}. Chưa kiểm lại xong (${out.error}), hãy bấm Quét lại.` }
  if (out.reverted) return { error: `${done}, nhưng Tự sửa đã hoàn tác đợt vừa sửa và tự tắt. ${out.note ?? ''}`.trim() }
  return { ok: `${done} và đã quét lại${out.fixed ? `, tự sửa thêm ${out.fixed} trang` : ''}.${site === DEMO_SITE ? '' : ' Web thật nhớ tạm tối đa 1 phút; nếu lỗi còn, đợi chút rồi bấm Quét lại.'}${out.note ? ` ${out.note}.` : ''}` }
}

/**
 * Bật / tắt Tự sửa của một web (site mẫu hoặc web thật đã được bật sửa từ dashboard). Web thật chỉ bật được khi đã cài gói
 * nhận sửa đổi. Bật là quét và sửa luôn (tối đa 25 trang một lượt). Tắt thì giữ những gì đã sửa, muốn bỏ thì Hoàn tác.
 */
export async function setAutoFix(_prev: AuditState, fd: FormData): Promise<AuditState> {
  const g = await requireAdmin()
  if (!g.ok) return { error: g.error }
  const site = String(fd.get('site') ?? DEMO_SITE)
  const on = fd.get('on') === '1'
  if (!isFixableSite(site)) return { error: 'Web này chưa được bật sửa từ dashboard' }
  if (on && site !== DEMO_SITE) {
    const installed = await checkInstalled(site)
    if (installed === null) return { error: 'Không kết nối được tới web để kiểm gói nhận sửa đổi, thử lại sau' }
    if (!installed) return { error: 'Không bật được Tự sửa: web chưa cài gói nhận sửa đổi (không thấy header x-seo-crm). Cần cài gói và kiểm tra cài đặt trước.' }
  }
  const sb = await createClient()
  const key = autoKeyFor(site)
  const { data: cur } = await sb.from('app_settings').select('value').eq('key', key).maybeSingle()
  const prev = parseAutoSetting(cur?.value)
  const { error } = await sb.from('app_settings').upsert({ key, value: { enabledAt: on ? new Date().toISOString() : null, lastRun: on ? null : prev.lastRun } }, { onConflict: 'key' })
  if (error) return { error: error.message }
  await writeAuditLog(g.me.userId, 'seo.auto_setting', 'site', site, { on })
  if (on) return rescan(site, g.me.userId, 'Đã bật Tự sửa')
  revalidatePath(`/audit/${site}`)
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

/** Câu báo số trang web chưa nhận lệnh làm mới (các trang đó vẫn được sửa, web tự cập nhật sau tối đa 1 giờ). */
const notRefreshed = (n: number) => (n ? ` (${n} trang chưa làm mới được, web sẽ tự cập nhật trong tối đa 1 giờ)` : '')

/**
 * Đẩy lại các sửa đổi đang áp dụng lên web. Mỗi lần web được build và upload bản mới, các trang dựng sẵn trở về nội dung lúc build
 * cho tới khi được làm mới; bấm nút này để web lấy lại sửa đổi (tối đa 25 trang một lần, bấm thêm nếu còn).
 */
export async function refreshApplied(_prev: AuditState, fd: FormData): Promise<AuditState> {
  const g = await requireAdmin()
  if (!g.ok) return { error: g.error }
  const site = String(fd.get('site') ?? '')
  if (site === DEMO_SITE || !isFixableSite(site)) return { error: 'Web này chưa được bật sửa từ dashboard' }
  const sb = await createClient()
  const { data, error } = await sb.from('seo_overrides').select('path').eq('site', site).eq('status', 'applied')
  if (error) return { error: error.message }
  const paths = [...new Set((data ?? []).map(r => String(r.path)))].slice(0, 25)
  if (!paths.length) return { error: 'Chưa có sửa đổi nào đang áp dụng' }
  const failed = await pushMany(site, paths)
  await writeAuditLog(g.me.userId, 'seo.refresh', 'site', site, { count: paths.length, failed })
  return failed === paths.length
    ? { error: 'Web không nhận lệnh làm mới. Kiểm tra web đã cài gói và đang chạy.' }
    : { ok: `Đã báo web làm mới ${paths.length - failed}/${paths.length} trang. Đợi vài giây rồi mở lại trang để xem.` }
}

const batchSchema = z.object({ site: z.string().max(80), code: z.string().max(40) })

/**
 * Sửa hàng loạt (thay đổi 017): một loại lỗi bấm-một-lần, nhiều trang. Máy chủ tự lấy danh sách trang từ lần quét gần nhất
 * (không nhận từ trình duyệt), tối đa BATCH_CAP trang mỗi đợt, các sửa đổi cùng một batch_id, quét lại một lần ở cuối.
 */
export async function applyFixBatch(_prev: AuditState, fd: FormData): Promise<AuditState> {
  const g = await requireAdmin()
  if (!g.ok) return { error: g.error }
  const p = batchSchema.safeParse(Object.fromEntries(fd))
  if (!p.success) return { error: 'Yêu cầu không hợp lệ' }
  const { site, code } = p.data
  if (site === DEMO_SITE || !isFixableSite(site)) return { error: 'Web này chưa được bật sửa hàng loạt' }
  if (!fixFieldOf(code)) return { error: 'Loại lỗi này không sửa hàng loạt được' }

  const sb = await createClient()
  const [audit, applied] = await Promise.all([
    loadAudit(sb, site),
    sb.from('seo_overrides').select('path, field').eq('site', site).eq('status', 'applied'),
  ])
  if (applied.error) return { error: applied.error.message }
  const issues = findIssues(audit.rows.map(r => r.page), audit.siteChecks.get(site))
  const plan = planBatch(site, issues, applied.data ?? [], code)
  if (!plan || !plan.items.length) return { error: 'Không còn trang nào cần sửa. Bấm Quét lại rồi thử lại.' }

  const batchId = crypto.randomUUID()
  const { data, error } = await sb.from('seo_overrides').insert(plan.items.map(it => ({
    site, path: it.path, field: plan.field, value: FIX_VALUE[plan.field], original: it.original, applied_by: g.me.userId, batch_id: batchId,
  }))).select('id, path')
  if (error || !data) {
    return { error: /batch_id/i.test(error?.message ?? '') ? 'Database chưa có cột batch_id. Cần chạy file SQL 20261219000001_seo_overrides_batch.sql.' : error?.message ?? 'Không áp dụng được' }
  }
  await writeAuditLog(g.me.userId, 'seo.apply_batch', 'batch', batchId, { site, code, field: plan.field, count: data.length, paths: data.map(d => d.path), ids: data.map(d => d.id) })
  const failed = await pushMany(site, data.map(d => d.path))
  return rescan(site, g.me.userId, `Đã sửa ${data.length} trang${notRefreshed(failed)}${plan.remaining ? `, còn ${plan.remaining} trang (bấm thêm một lần nữa)` : ''}`)
}

/** Hoàn tác cả đợt: các sửa đổi còn đang áp dụng của đợt đó về giá trị gốc; sửa đổi đã hoàn tác lẻ trước đó thì bỏ qua. */
export async function revertBatch(_prev: AuditState, fd: FormData): Promise<AuditState> {
  const g = await requireAdmin()
  if (!g.ok) return { error: g.error }
  const id = z.uuid().safeParse(fd.get('batch'))
  if (!id.success) return { error: 'Đợt không hợp lệ' }
  const sb = await createClient()
  const { data, error } = await sb.from('seo_overrides').update({ status: 'reverted', reverted_at: new Date().toISOString() })
    .eq('batch_id', id.data).eq('status', 'applied').select('site, path, field')
  if (error) return { error: error.message }
  if (!data?.length) return { error: 'Đợt này đã được hoàn tác' }
  const site = String(data[0].site)
  await writeAuditLog(g.me.userId, 'seo.revert_batch', 'batch', id.data, { site, count: data.length, paths: data.map(d => d.path) })
  const failed = await pushMany(site, data.map(d => String(d.path)))
  return rescan(site, g.me.userId, `Đã hoàn tác cả đợt (${data.length} trang)${notRefreshed(failed)}`)
}
