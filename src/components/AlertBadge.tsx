'use client'
import { usePathname } from 'next/navigation'
import { useEffect, useSyncExternalStore } from 'react'
import { alertKey, parseSeen, unseenAlerts, type BadgeAlert } from '@/lib/seen-alerts'

const EVENT = 'vea:seen-alerts'
const subscribe = (onChange: () => void) => {
  window.addEventListener(EVENT, onChange)
  window.addEventListener('storage', onChange)   // xem ở tab khác cũng cập nhật
  return () => { window.removeEventListener(EVENT, onChange); window.removeEventListener('storage', onChange) }
}
const read = (key: string) => { try { return localStorage.getItem(key) ?? '[]' } catch { return '[]' } }

/** Số cảnh báo ĐANG MỞ cạnh mục Alerts, còn đó tới khi được giải quyết. Đỏ: có cảnh báo chưa xem. */
export function AlertBadge({ alerts, user }: { alerts: BadgeAlert[]; user: string }) {
  const key = `vea-seen-alerts:${user}`
  const path = usePathname()
  // Máy chủ không biết người dùng đã xem gì: không vẽ số cho tới khi đọc được ở trình duyệt.
  const raw = useSyncExternalStore(subscribe, () => read(key), () => null)

  useEffect(() => {
    if (path !== '/alerts') return
    const next = JSON.stringify(alerts.map(alertKey))
    if (read(key) === next) return
    try { localStorage.setItem(key, next) } catch { return }
    window.dispatchEvent(new Event(EVENT))
  }, [path, alerts, key])

  if (!alerts.length) return null
  // Chưa đọc được ở trình duyệt thì coi như đã xem, để số không chớp đỏ.
  const unseen = raw === null ? [] : unseenAlerts(alerts, parseSeen(raw))
  return (
    <span className={`rounded-full px-1.5 text-[10px] font-bold ${unseen.length ? 'bg-bad text-white' : 'bg-line text-fg'}`}
      title={`${alerts.length} cảnh báo đang mở${unseen.length ? `, ${unseen.length} chưa xem` : ''}`}>
      {alerts.length}
    </span>
  )
}
