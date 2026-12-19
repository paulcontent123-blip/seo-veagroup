'use server'
import { validateInput, type RawInput } from '@/lib/kwp/guard'
import { runResearch, type ResearchResult } from '@/lib/kwp/service'
import { loadRun, supabaseKwpStore } from '@/lib/kwp/store'
import type { KwpRow } from '@/lib/kwp/types'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { writeAuditLog } from '@/lib/users/admin-api'
import { getSessionProfile, requireAdmin } from '@/lib/users/session'

/** Chạy một lần Keyword Research. Chỉ Admin (mỗi lần tốn credit). Đầu vào được kiểm lại ở đây, không tin trình duyệt. */
export async function runKeywordResearch(raw: RawInput): Promise<ResearchResult> {
  const g = await requireAdmin()
  if (!g.ok) return { ok: false, error: g.error }
  const v = validateInput({ kind: String(raw?.kind), text: String(raw?.text ?? ''), limit: Number(raw?.limit), targetSite: raw?.targetSite ? String(raw.targetSite) : undefined })
  if ('error' in v) return { ok: false, error: v.error }
  try {
    const result = await runResearch(supabaseKwpStore(createAdminClient()), v.input, g.me.userId)
    if (result.ok) {
      // Nhật ký chỉ ghi chế độ, số từ khóa và credit; không ghi từ khóa, không bao giờ ghi key.
      await writeAuditLog(g.me.userId, 'kwp.research', 'kw_research_runs', v.input.kind, { keywords: v.input.keywords.length, credits: result.credits, cached: result.cached }).catch(() => undefined)
    }
    return result
  } catch {
    return { ok: false, error: 'Không chạy được Keyword Research. Thử lại sau.' }
  }
}

/** Mở lại một lần tìm đã lưu (không tốn credit). Mọi thành viên đang hoạt động xem được, theo RLS của bảng. */
export async function openKwpRun(id: string): Promise<{ rows: KwpRow[]; createdAt: string; kind: 'ideas' | 'volume' } | { error: string }> {
  const me = await getSessionProfile()
  if (!me || me.status !== 'active') return { error: 'Chưa đăng nhập hoặc tài khoản đã bị vô hiệu hóa' }
  if (!/^[0-9a-f-]{36}$/i.test(String(id))) return { error: 'Mã lần tìm không hợp lệ' }
  const run = await loadRun(await createClient(), id)
  return run ?? { error: 'Không tìm thấy lần tìm này' }
}
