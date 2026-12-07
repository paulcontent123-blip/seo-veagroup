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

/** Số cảnh báo CHƯA XEM cạnh mục Alerts. Mở trang Alerts là coi như đã xem. */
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

  if (raw === null) return null
  const unseen = unseenAlerts(alerts, parseSeen(raw))
  if (!unseen.length) return null
  return (
    <span className={`rounded-full px-1.5 text-[10px] font-bold text-white ${unseen.some(a => a.severity === 'critical') ? 'bg-bad' : 'bg-warn'}`}
      title={`${unseen.length} cảnh báo Critical/High chưa xem`}>
      {unseen.length}
    </span>
  )
}
