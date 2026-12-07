'use server'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { iso } from '@/lib/dates'
import { canTransition, resolveDoneOn, TASK_STATUSES, type TaskStatus } from '@/lib/tasks/status'
import { createClient } from '@/lib/supabase/server'
import { writeAuditLog } from '@/lib/users/admin-api'
import { requireAdmin } from '@/lib/users/session'

export type TaskFormState = { error?: string; ok?: boolean } | null

const emptyToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v)
const optionalUuid = z.preprocess(emptyToNull, z.uuid().nullable())
const optionalDate = z.preprocess(emptyToNull, z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày không hợp lệ').nullable())

const createSchema = z.object({
  hostname: z.string().min(3).max(100),
  title: z.string().trim().min(3, 'Tiêu đề tối thiểu 3 ký tự').max(200, 'Tiêu đề tối đa 200 ký tự'),
  description: z.string().max(2000, 'Mô tả tối đa 2000 ký tự').default(''),
  assigneeId: optionalUuid,
  dueDate: optionalDate,
  source: z.enum(['alert', 'seo_action', 'manual']),
  alertId: optionalUuid,
  actionKey: z.preprocess(emptyToNull, z.string().max(50).nullable()),
})

const firstIssue = (e: z.ZodError) => e.issues[0]?.message ?? 'Dữ liệu không hợp lệ'

async function assigneeValid(sb: Awaited<ReturnType<typeof createClient>>, id: string | null): Promise<boolean> {
  if (!id) return true
  const { data } = await sb.rpc('member_directory')
  return ((data ?? []) as { id: string }[]).some(m => m.id === id)
}

export async function createTask(_prev: TaskFormState, fd: FormData): Promise<TaskFormState> {
  const g = await requireAdmin()
  if (!g.ok) return { error: g.error }
  const p = createSchema.safeParse(Object.fromEntries(fd))
  if (!p.success) return { error: firstIssue(p.error) }
  const v = p.data
  if (v.source === 'alert' && !v.alertId) return { error: 'Việc từ cảnh báo phải gắn với một cảnh báo' }

  const sb = await createClient()
  const { data: dom } = await sb.from('domains').select('id').eq('hostname', v.hostname).maybeSingle()
  if (!dom) return { error: 'Không tìm thấy domain' }
  if (!(await assigneeValid(sb, v.assigneeId))) return { error: 'Người nhận không hợp lệ hoặc đã bị vô hiệu hóa' }

  const { data, error } = await sb.from('tasks').insert({
    domain_id: dom.id, source: v.source, alert_id: v.alertId, action_key: v.actionKey, title: v.title,
    description: v.description, assignee_id: v.assigneeId, due_date: v.dueDate, created_by: g.me.userId,
  }).select('id').single()
  if (error || !data) return { error: error?.message ?? 'Không tạo được việc' }

  await writeAuditLog(g.me.userId, 'task.create', 'task', data.id, { hostname: v.hostname, source: v.source, assigneeId: v.assigneeId })
  revalidatePath('/tasks'); revalidatePath(`/domains/${v.hostname}`)
  redirect(`/tasks?task=${data.id}`)
}

const updateSchema = z.object({
  taskId: z.uuid(),
  status: z.enum(TASK_STATUSES as [TaskStatus, ...TaskStatus[]]),
  assigneeId: optionalUuid,
  dueDate: optionalDate,
  doneOn: optionalDate,
  resultNote: z.preprocess(emptyToNull, z.string().max(2000, 'Ghi chú tối đa 2000 ký tự').nullable()),
})

export async function updateTask(_prev: TaskFormState, fd: FormData): Promise<TaskFormState> {
  const g = await requireAdmin()
  if (!g.ok) return { error: g.error }
  const p = updateSchema.safeParse(Object.fromEntries(fd))
  if (!p.success) return { error: firstIssue(p.error) }
  const v = p.data

  const sb = await createClient()
  const { data: cur } = await sb.from('tasks').select('status, domains(hostname)').eq('id', v.taskId).maybeSingle()
  if (!cur) return { error: 'Không tìm thấy việc' }
  if (!canTransition(cur.status as TaskStatus, v.status)) return { error: 'Không thể chuyển trạng thái này' }
  const done = resolveDoneOn(v.status, v.doneOn, iso(new Date()))
  if ('error' in done) return { error: done.error }
  if (!(await assigneeValid(sb, v.assigneeId))) return { error: 'Người nhận không hợp lệ hoặc đã bị vô hiệu hóa' }

  const { data, error } = await sb.from('tasks').update({
    status: v.status, assignee_id: v.assigneeId, due_date: v.dueDate, result_note: v.resultNote, done_on: done.doneOn,
  }).eq('id', v.taskId).select('id')
  if (error) return { error: error.message }
  if (!data?.length) return { error: 'Không cập nhật được (không có quyền hoặc không tìm thấy)' }

  await writeAuditLog(g.me.userId, 'task.update', 'task', v.taskId, { from: cur.status, to: v.status, assigneeId: v.assigneeId, doneOn: done.doneOn })
  const host = (cur.domains as unknown as { hostname: string } | null)?.hostname
  revalidatePath('/tasks'); if (host) revalidatePath(`/domains/${host}`)
  return { ok: true }
}
