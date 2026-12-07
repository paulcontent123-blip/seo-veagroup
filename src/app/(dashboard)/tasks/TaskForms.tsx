'use client'
import { useActionState } from 'react'
import { createTask, updateTask, type TaskFormState } from './actions'
import { STATUS_LABEL, type TaskStatus } from '@/lib/tasks/status'

const field = 'w-full rounded-lg border border-line bg-bg2 px-3 py-2 text-sm outline-none focus:border-accent'
const label = 'mb-1 block text-[11px] font-semibold uppercase tracking-wide text-muted'
const primary = 'rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60'

interface Opt { id: string; label: string }

export function CreateTaskForm({ domains, members, defaults }: {
  domains: { hostname: string; name: string }[]; members: Opt[]
  defaults: { hostname: string; title: string; description: string; source: string; alertId: string; actionKey: string }
}) {
  const [state, action, pending] = useActionState<TaskFormState, FormData>(createTask, null)
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="source" value={defaults.source} />
      <input type="hidden" name="alertId" value={defaults.alertId} />
      <input type="hidden" name="actionKey" value={defaults.actionKey} />
      <div>
        <label className={label} htmlFor="hostname">Domain</label>
        <select id="hostname" name="hostname" required defaultValue={defaults.hostname} className={field}>
          <option value="" disabled>Chọn domain…</option>
          {domains.map(d => <option key={d.hostname} value={d.hostname}>{d.name} ({d.hostname})</option>)}
        </select>
      </div>
      <div>
        <label className={label} htmlFor="title">Tiêu đề</label>
        <input id="title" name="title" required minLength={3} maxLength={200} defaultValue={defaults.title} className={field} />
      </div>
      <div>
        <label className={label} htmlFor="description">Mô tả</label>
        <textarea id="description" name="description" rows={4} maxLength={2000} defaultValue={defaults.description} className={field} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={label} htmlFor="assigneeId">Người nhận</label>
          <select id="assigneeId" name="assigneeId" defaultValue="" className={field}>
            <option value="">Chưa giao</option>
            {members.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
        </div>
        <div>
          <label className={label} htmlFor="dueDate">Hạn</label>
          <input id="dueDate" name="dueDate" type="date" className={field} />
        </div>
      </div>
      {state?.error && <p role="alert" className="text-sm text-bad">{state.error}</p>}
      <button disabled={pending} className={primary}>{pending ? 'Đang tạo…' : 'Tạo việc'}</button>
    </form>
  )
}

export function EditTaskForm({ task, members, allowed }: {
  task: { id: string; status: TaskStatus; assigneeId: string | null; dueDate: string | null; doneOn: string | null; resultNote: string | null }
  members: Opt[]; allowed: TaskStatus[]
}) {
  const [state, action, pending] = useActionState<TaskFormState, FormData>(updateTask, null)
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="taskId" value={task.id} />
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={label} htmlFor="status">Trạng thái</label>
          <select id="status" name="status" defaultValue={task.status} className={field}>
            {allowed.map(s => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </select>
        </div>
        <div>
          <label className={label} htmlFor="doneOn">Ngày đã sửa (khi Xong)</label>
          <input id="doneOn" name="doneOn" type="date" defaultValue={task.doneOn ?? ''} className={field} />
        </div>
        <div>
          <label className={label} htmlFor="assigneeId">Người nhận</label>
          <select id="assigneeId" name="assigneeId" defaultValue={task.assigneeId ?? ''} className={field}>
            <option value="">Chưa giao</option>
            {members.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
        </div>
        <div>
          <label className={label} htmlFor="dueDate">Hạn</label>
          <input id="dueDate" name="dueDate" type="date" defaultValue={task.dueDate ?? ''} className={field} />
        </div>
      </div>
      <div>
        <label className={label} htmlFor="resultNote">Đã sửa gì (ghi chú)</label>
        <textarea id="resultNote" name="resultNote" rows={3} maxLength={2000} defaultValue={task.resultNote ?? ''} className={field}
          placeholder="Ví dụ: viết lại title 12 trang, thêm mô tả cho 5 trang…" />
      </div>
      {state?.error && <p role="alert" className="text-sm text-bad">{state.error}</p>}
      {state?.ok && <p role="status" className="text-sm text-ok">Đã lưu.</p>}
      <button disabled={pending} className={primary}>{pending ? 'Đang lưu…' : 'Lưu'}</button>
    </form>
  )
}
