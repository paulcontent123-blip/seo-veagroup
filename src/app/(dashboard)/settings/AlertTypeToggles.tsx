'use client'
import { useTransition } from 'react'
import { withToast } from '@/components/toast'
import { ALERT_TYPE_INFO, confirmDisableText, type AlertType } from '@/lib/settings/alert-types'
import { setAlertEnabled } from './actions'

/** Công tắc bật/tắt từng loại cảnh báo (thay đổi 030). Đổi là lưu ngay; tắt thì hỏi lại trước. */
export function AlertTypeToggles({ items, canEdit }: { items: { type: AlertType; enabled: boolean; open: number }[]; canEdit: boolean }) {
  const [pending, start] = useTransition()
  const toggle = (type: AlertType, enabled: boolean, open: number) => {
    if (enabled && !confirm(confirmDisableText(type, open))) return
    start(async () => { await withToast(() => setAlertEnabled(type, !enabled)) })
  }
  return (
    <ul>
      {items.map(({ type, enabled, open }) => {
        const { label, desc } = ALERT_TYPE_INFO[type]
        return (
          <li key={type} className="flex items-center gap-3 border-b border-line/60 py-2.5 first:pt-0 last:border-0 last:pb-0">
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold">{label}{open > 0 && <span className="tabular ml-2 rounded-full bg-warn/15 px-2 py-0.5 text-[10px] text-warn">{open} đang mở</span>}</div>
              <p className="text-[11px] text-muted">{desc}</p>
            </div>
            <span className={`text-[11px] font-semibold ${enabled ? 'text-ok' : 'text-muted'}`}>{enabled ? 'Bật' : 'Tắt'}</span>
            <button type="button" role="switch" aria-checked={enabled} aria-label={`Cảnh báo ${label}`} disabled={!canEdit || pending} onClick={() => toggle(type, enabled, open)}
              className={`relative h-5 w-9 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${enabled ? 'bg-ok' : 'bg-faint'}`}>
              <span className={`absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white transition-transform ${enabled ? 'translate-x-4' : ''}`} />
            </button>
          </li>
        )
      })}
    </ul>
  )
}
