'use client'
import { useState, useTransition } from 'react'
import { withToast } from '@/components/toast'
import { saveAlertEmail, saveThresholds, sendTestEmail } from './actions'

const input = 'w-full rounded-lg border border-line bg-bg px-3 py-2 text-xs outline-none focus:border-accent disabled:opacity-60'
const label = 'mb-1 block text-[11px] font-bold uppercase tracking-wide text-muted'
const primary = 'rounded-md bg-accent px-[18px] py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-60'
const plain = 'rounded-md border border-line bg-bg px-[18px] py-2 text-xs font-semibold text-muted hover:border-accent hover:text-accent disabled:opacity-60'

const FIELDS: [name: string, text: string, step: string][] = [
  ['clickHigh', 'Click drop: báo khi giảm trên (%)', '1'],
  ['clickCritical', 'Click drop: gửi email khi giảm trên (%)', '1'],
  ['minClicks', 'Click drop: kỳ trước cần tối thiểu (clicks)', '1'],
  ['positionDiff', 'Position drop: tụt trên (bậc)', '0.1'],
  ['minImpressions', 'Position drop: mỗi kỳ cần tối thiểu (lượt hiển thị)', '1'],
  ['slowMs', 'Response time: báo khi trung bình trên (ms)', '50'],
  ['slowHighMs', 'Response time: mức High khi trên (ms)', '50'],
  ['minChecks', 'Response time: số lần đo tối thiểu', '1'],
  ['consecutive', 'Uptime down: số lần lỗi liên tiếp', '1'],
]

export function ThresholdForm({ values, canEdit }: { values: Record<string, number | string>; canEdit: boolean }) {
  // Giữ giá trị đang gõ khi lưu lỗi (form React sẽ tự đặt lại ô không điều khiển).
  const [v, setV] = useState(values)
  const [pending, start] = useTransition()
  return (
    <form className="grid gap-3" onSubmit={e => {
      e.preventDefault()
      const fd = new FormData(e.currentTarget)
      start(async () => { await withToast(() => saveThresholds(null, fd)) })
    }}>
      {FIELDS.map(([name, text, step]) => (
        <div key={name}>
          <label className={label} htmlFor={name}>{text}</label>
          <input id={name} name={name} type="number" step={step} min="0" required disabled={!canEdit} className={input}
            value={v[name]} onChange={e => setV(x => ({ ...x, [name]: e.target.value }))} />
        </div>
      ))}
      {canEdit && <button disabled={pending} className={`${primary} w-fit`}>{pending ? 'Đang lưu…' : 'Lưu cài đặt'}</button>}
    </form>
  )
}

export function AlertEmailForm({ enabled, recipients, configured }: { enabled: boolean; recipients: string[]; configured: boolean }) {
  const [on, setOn] = useState(enabled)
  const [text, setText] = useState(recipients.join(', '))
  const [pending, start] = useTransition()
  return (
    <form className="grid gap-2.5" onSubmit={e => {
      e.preventDefault()
      const fd = new FormData(e.currentTarget)
      start(async () => { await withToast(() => saveAlertEmail(null, fd)) })
    }}>
      {!configured && (
        <p className="rounded-lg border border-warn/30 bg-warn/10 px-3 py-2 text-[11px] text-warn">
          Chưa gửi được thư: máy chủ cần hai biến môi trường <b>RESEND_API_KEY</b> và <b>ALERT_EMAIL_FROM</b>. Bạn vẫn lưu được danh sách nhận.
        </p>
      )}
      <div>
        <label className={label} htmlFor="recipients">Email (nhiều địa chỉ cách nhau bằng dấu phẩy)</label>
        <input id="recipients" name="recipients" value={text} onChange={e => setText(e.target.value)} placeholder="seo@veagroup.com" className={input} />
      </div>
      <label className="flex items-center gap-2 text-xs text-muted">
        <input type="checkbox" name="enabled" checked={on} onChange={e => setOn(e.target.checked)} />
        Gửi email khi có cảnh báo khẩn mới (web sập, clicks giảm rất mạnh)
      </label>
      <div className="flex flex-wrap gap-2">
        <button disabled={pending} className={primary}>{pending ? 'Đang lưu…' : 'Cập nhật'}</button>
        <button type="button" disabled={pending || !configured} className={plain} onClick={() => start(async () => { await withToast(sendTestEmail) })}>Gửi thư thử</button>
      </div>
    </form>
  )
}
