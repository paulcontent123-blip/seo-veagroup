// Nối `runAutoCycle` (thay đổi 028) với DB, web thật và nhật ký. Dùng chung cho nút Quét và lịch quét tự động (029).
import type { SupabaseClient } from '@supabase/supabase-js'
import { writeAuditLog } from '@/lib/users/admin-api'
import type { OverrideHistory } from './auto'
import { autoKeyFor, parseAutoSetting, runAutoCycle, type AutoCycleResult, type AutoDeps, type AutoStore } from './autorun'
import { findIssues } from './rules'
import { checkInstalled, pushMany } from './site-link'
import { DEMO_SITE, loadAudit, runScan } from './store'

/** Ngân sách thời gian báo web làm mới trong một lượt tự sửa (tổng cả trang chỉ có 60 giây). */
const PUSH_BUDGET_MS = 20_000

export function dbAutoStore(sb: SupabaseClient, userId: string | null): AutoStore {
  return {
    async getSetting(site) {
      const { data, error } = await sb.from('app_settings').select('value').eq('key', autoKeyFor(site)).maybeSingle()
      if (error) throw new Error(error.message)
      return parseAutoSetting(data?.value)
    },
    async saveSetting(site, s) {
      const { error } = await sb.from('app_settings').upsert({ key: autoKeyFor(site), value: s }, { onConflict: 'key' })
      if (error) throw new Error(error.message)
    },
    async history(site): Promise<OverrideHistory[]> {
      const { data, error } = await sb.from('seo_overrides').select('path, field, status, reverted_at').eq('site', site)
      if (error) throw new Error(error.message)
      return (data ?? []) as OverrideHistory[]
    },
    async insertFixes(site, fixes, batchId) {
      const rows = fixes.map(f => ({ site, path: f.path, field: f.field, value: f.value, applied_by: null }))
      const withBatch = await sb.from('seo_overrides').insert(rows.map(r => ({ ...r, batch_id: batchId }))).select('id, path')
      if (!withBatch.error) return (withBatch.data ?? []) as { id: string; path: string }[]
      // Chưa chạy migration batch_id: vẫn ghi được, chỉ không gom được theo đợt (hoàn tác theo từng id).
      if (!/batch_id/i.test(withBatch.error.message)) return { error: withBatch.error.message }
      const plain = await sb.from('seo_overrides').insert(rows).select('id, path')
      return plain.error ? { error: plain.error.message } : ((plain.data ?? []) as { id: string; path: string }[])
    },
    async revert(ids) {
      const done = await sb.from('seo_overrides').update({ status: 'reverted', reverted_at: new Date().toISOString() }).in('id', ids).eq('status', 'applied').select('id')
      if (done.error) throw new Error(done.error.message)
      if ((done.data?.length ?? 0) >= ids.length) return
      // Ít dòng hơn: hoặc có bản đã được người hoàn tác trước, hoặc database lặng lẽ không cho ghi. Đọc lại để chắc.
      const left = await sb.from('seo_overrides').select('id').in('id', ids).eq('status', 'applied')
      if (left.error) throw new Error(left.error.message)
      if (left.data?.length) throw new Error(`còn ${left.data.length} bản vẫn đang áp dụng`)
    },
    async audit(action, entityId, diff) {
      await writeAuditLog(userId, action, 'batch', entityId, diff)
    },
  }
}

export function dbAutoDeps(sb: SupabaseClient, userId: string | null): AutoDeps {
  return {
    scan: site => runScan(sb, site, userId),
    async issues(site) {
      const { rows, siteChecks } = await loadAudit(sb, site, { text: false })
      return findIssues(rows.map(r => r.page), siteChecks.get(site))
    },
    installed: async site => (site === DEMO_SITE ? true : checkInstalled(site)),
    push: (site, paths) => pushMany(site, paths, PUSH_BUDGET_MS),
    now: () => Date.now(),
  }
}

/** Quét một web; nếu Tự sửa của web đó đang bật thì sửa, quét lại và kiểm an toàn. Chạy với quyền của người bấm (Admin), hoặc service role và `userId` null khi do lịch gọi. */
export function runWithAuto(sb: SupabaseClient, site: string, userId: string | null): Promise<AutoCycleResult> {
  return runAutoCycle(site, dbAutoDeps(sb, userId), dbAutoStore(sb, userId))
}
