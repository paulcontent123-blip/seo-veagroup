export type TaskStatus = 'open' | 'in_progress' | 'done' | 'cancelled'
export const TASK_STATUSES: TaskStatus[] = ['open', 'in_progress', 'done', 'cancelled']
export const STATUS_LABEL: Record<TaskStatus, string> = {
  open: 'Mới', in_progress: 'Đang làm', done: 'Xong', cancelled: 'Đã hủy',
}

const NEXT: Record<TaskStatus, TaskStatus[]> = {
  open: ['in_progress', 'done', 'cancelled'],
  in_progress: ['open', 'done', 'cancelled'],
  done: ['in_progress'],        // mở lại khi phát hiện chưa xong thật
  cancelled: ['open'],
}

export const canTransition = (from: TaskStatus, to: TaskStatus) => from === to || NEXT[from].includes(to)

export const isActive = (s: TaskStatus) => s === 'open' || s === 'in_progress'

/** Quá hạn: còn đang làm và hạn đã qua (so theo ngày YYYY-MM-DD). */
export const isOverdue = (t: { status: TaskStatus; dueDate: string | null }, today: string) =>
  isActive(t.status) && t.dueDate !== null && t.dueDate < today

/**
 * Giá trị `done_on` hợp lệ khi đổi trạng thái: done bắt buộc có ngày (mặc định hôm nay), ngày không ở tương lai;
 * trạng thái khác thì không có ngày (khớp CHECK trong DB).
 */
export function resolveDoneOn(status: TaskStatus, requested: string | null | undefined, today: string): { doneOn: string | null } | { error: string } {
  if (status !== 'done') return { doneOn: null }
  const d = requested || today
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return { error: 'Ngày hoàn thành không hợp lệ' }
  if (d > today) return { error: 'Ngày hoàn thành không được ở tương lai' }
  return { doneOn: d }
}
