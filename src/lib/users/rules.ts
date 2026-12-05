// Quy tắc phân quyền phản chiếu trigger DB, dùng để báo lỗi sớm trên giao diện.
// DB mới là chốt chặn thật (profiles_protect_admins).
export type Role = 'viewer' | 'admin'
export type Status = 'active' | 'disabled'
export interface Member { id: string; role: Role; status: Status }

const isActiveAdmin = (m: Member) => m.role === 'admin' && m.status === 'active'

/** Thay đổi `target` thành `next` có để hệ thống mất Admin hoạt động cuối cùng không? */
export function wouldRemoveLastAdmin(members: Member[], targetId: string, next: Partial<Pick<Member, 'role' | 'status'>>): boolean {
  const target = members.find(m => m.id === targetId)
  if (!target || !isActiveAdmin(target)) return false
  const after: Member = { ...target, ...next }
  if (isActiveAdmin(after)) return false
  return !members.some(m => m.id !== targetId && isActiveAdmin(m))
}

/** Lý do không cho thực hiện, hoặc null nếu được. */
export function changeBlockedReason(members: Member[], actorId: string, targetId: string, next: Partial<Pick<Member, 'role' | 'status'>>): string | null {
  if (actorId === targetId && next.status === 'disabled') return 'Không thể tự vô hiệu hóa tài khoản của chính mình'
  if (wouldRemoveLastAdmin(members, targetId, next)) return 'Không thể hạ quyền hoặc vô hiệu hóa quản trị viên cuối cùng'
  return null
}
