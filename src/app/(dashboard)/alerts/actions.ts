'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { writeAuditLog } from '@/lib/users/admin-api'
import { requireAdmin } from '@/lib/users/session'

export type AlertActionState = { error?: string; ok?: boolean } | null

const idSchema = z.uuid()

/** Xác nhận đã xem: open → acked. Chạy bằng phiên của Admin nên RLS (alerts_admin_update) là chốt chặn thật. */
export async function ackAlert(alertId: string): Promise<AlertActionState> {
  const g = await requireAdmin()
  if (!g.ok) return { error: g.error }
  const id = idSchema.safeParse(alertId)
  if (!id.success) return { error: 'Cảnh báo không hợp lệ' }

  const sb = await createClient()
  const { data, error } = await sb.from('alerts')
    .update({ status: 'acked', acked_by: g.me.userId, acked_at: new Date().toISOString() })
    .eq('id', id.data).eq('status', 'open').select('id')
  if (error) return { error: error.message }
  if (!data?.length) return { error: 'Cảnh báo không còn ở trạng thái "đang mở" (có thể đã được xử lý)' }

  await writeAuditLog(g.me.userId, 'alert.ack', 'alert', id.data, {})
  revalidatePath('/alerts'); revalidatePath('/')
  return { ok: true }
}

/** Đánh dấu đã xử lý: open/acked → resolved. Nếu điều kiện còn ở lần đồng bộ sau, hệ thống mở cảnh báo mới. */
export async function resolveAlert(alertId: string): Promise<AlertActionState> {
  const g = await requireAdmin()
  if (!g.ok) return { error: g.error }
  const id = idSchema.safeParse(alertId)
  if (!id.success) return { error: 'Cảnh báo không hợp lệ' }

  const sb = await createClient()
  const { data, error } = await sb.from('alerts')
    .update({ status: 'resolved', resolved_by: g.me.userId, resolved_at: new Date().toISOString() })
    .eq('id', id.data).in('status', ['open', 'acked']).select('id')
  if (error) return { error: error.message }
  if (!data?.length) return { error: 'Cảnh báo đã được đóng trước đó' }

  await writeAuditLog(g.me.userId, 'alert.resolve', 'alert', id.data, {})
  revalidatePath('/alerts'); revalidatePath('/')
  return { ok: true }
}
