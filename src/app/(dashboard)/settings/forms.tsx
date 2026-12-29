'use client'
import { useState, useTransition } from 'react'
import { withToast } from '@/components/toast'
import type { ScanSchedule } from '@/lib/jobs/seo-schedule'
import { saveAlertEmail, saveScanSchedule, saveThresholds, sendTestEmail } from './actions'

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

export function ScanScheduleForm({ schedule }: { schedule: ScanSchedule }) {
  const [cycle, setCycle] = useState(schedule.paused ? 'pause' : String(schedule.everyDays))
  const [auto, setAuto] = useState(schedule.autoFix)
  const [pending, start] = useTransition()
  return (
    <form className="grid gap-3 text-xs" onSubmit={e => {
      e.preventDefault()
      const fd = new FormData(e.currentTarget)
      if (auto && !schedule.autoFix && !confirm('Cho lịch tự sửa web lúc 2 giờ sáng?\n\nChỉ áp cho web đang bật Tự sửa. Mỗi web tối đa 25 trang, trang hỏng thì tự hoàn tác, nhưng lúc đó không có người theo dõi.')) return
      start(async () => { await withToast(() => saveScanSchedule(null, fd)) })
    }}>
      <div role="radiogroup" aria-label="Chu kỳ quét" className="flex flex-wrap gap-4">
        {([['3', '3 ngày một lần'], ['7', '1 tuần một lần'], ['pause', 'Tạm dừng']] as const).map(([v, l]) => (
          <label key={v} className="flex items-center gap-1.5"><input type="radio" name="cycle" value={v} checked={cycle === v} onChange={() => setCycle(v)} />{l}</label>
        ))}
      </div>
      <label className="flex items-start gap-2 text-muted">
        <input type="checkbox" name="autoFix" className="mt-0.5" checked={auto} onChange={e => setAuto(e.target.checked)} />
        <span>Cho lịch <b>tự sửa</b> ở các web đang bật Tự sửa. Bỏ trống thì lịch chỉ quét, việc sửa chờ người bấm.</span>
      </label>
      <button disabled={pending} className={`${primary} w-fit`}>{pending ? 'Đang lưu…' : 'Lưu lịch quét'}</button>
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
