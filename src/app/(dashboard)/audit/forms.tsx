'use client'
import { useActionState, useState } from 'react'
import { withToast } from '@/components/toast'
import { applyFix, applyFixBatch, applyOverride, checkInstall, measureSpeed, refreshApplied, revertBatch, revertOverride, scanSite, setAutoFix, type AuditState } from './actions'

const btn = 'rounded-lg border border-line px-3 py-1.5 text-xs hover:bg-line/50 disabled:opacity-50'
const primary = 'rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-60'

/** Bọc server action để kết quả hiện thành thông báo. */
const notify = (action: (prev: AuditState, fd: FormData) => Promise<AuditState>) =>
  (prev: AuditState, fd: FormData) => withToast(() => action(prev, fd))

export function ScanButton({ site, label = 'Quét', strong }: { site: string; label?: string; strong?: boolean }) {
  const [, action, pending] = useActionState<AuditState, FormData>(notify(scanSite), null)
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="site" value={site} />
      <button disabled={pending} className={strong ? primary : btn}>{pending ? 'Đang quét…' : label}</button>
    </form>
  )
}

/** "Đo ngay" tốc độ cả web (035); một lần đo có thể hơn một phút. */
export function MeasureSpeedButton({ site }: { site: string }) {
  const [, action, pending] = useActionState<AuditState, FormData>(notify(measureSpeed), null)
  return (
    <form action={action} className="shrink-0">
      <input type="hidden" name="site" value={site} />
      <button disabled={pending} className={btn}>{pending ? 'Đang đo…' : 'Đo ngay'}</button>
      <span role="status" className="block text-[11px] text-muted">{pending ? 'Có thể hơn một phút' : ''}</span>
    </form>
  )
}

export function ApplyForm({ site, path, field, suggestion, original }: { site: string; path: string; field: 'title' | 'description'; suggestion: string; original: string | null }) {
  const [, action, pending] = useActionState<AuditState, FormData>(notify(applyOverride), null)
  const [value, setValue] = useState(suggestion)
  const max = field === 'title' ? 70 : 170
  return (
    <form action={action} className="mt-2 space-y-2 rounded-lg border border-line p-3">
      <input type="hidden" name="site" value={site} />
      <input type="hidden" name="path" value={path} />
      <input type="hidden" name="field" value={field} />
      <input type="hidden" name="original" value={original ?? ''} />
      <div className="grid gap-2 text-xs md:grid-cols-2">
        <div>
          <div className="mb-1 font-semibold text-muted">Trước</div>
          <div className="rounded-md bg-line/40 p-2">{original ?? <i className="text-muted">(chưa có)</i>}</div>
        </div>
        <label>
          <div className="mb-1 flex justify-between font-semibold text-muted"><span>Sau (sửa được)</span><span className={value.length > max ? 'text-bad' : ''}>{value.length}/{max}</span></div>
          <textarea name="value" rows={field === 'title' ? 2 : 3} value={value} onChange={e => setValue(e.target.value)}
            className="w-full rounded-md border border-line bg-bg2 p-2 text-xs outline-none focus:border-accent" />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button disabled={pending || value.length > max || !value.trim()} className={primary}>{pending ? 'Đang áp dụng…' : 'Duyệt và áp dụng'}</button>
      </div>
    </form>
  )
}

/** Lỗi index sửa bằng một lần bấm: mở ra xem trước và sau rồi mới xác nhận. */
export function FixForm({ site, path, code, before, after }: { site: string; path: string; code: string; before: string; after: string }) {
  const [, action, pending] = useActionState<AuditState, FormData>(notify(applyFix), null)
  return (
    <details className="mt-2">
      <summary className={`inline-block cursor-pointer list-none ${primary} [&::-webkit-details-marker]:hidden`}>Sửa</summary>
      <form action={action} className="mt-2 space-y-2 rounded-lg border border-line p-3">
        <input type="hidden" name="site" value={site} />
        <input type="hidden" name="path" value={path} />
        <input type="hidden" name="code" value={code} />
        <input type="hidden" name="original" value={before} />
        <div className="grid gap-2 text-xs md:grid-cols-2">
          <div><div className="mb-1 font-semibold text-muted">Trước</div><div className="break-all rounded-md bg-line/40 p-2">{before}</div></div>
          <div><div className="mb-1 font-semibold text-muted">Sau</div><div className="break-all rounded-md bg-ok/10 p-2">{after}</div></div>
        </div>
        <button disabled={pending} className={primary}>{pending ? 'Đang sửa và quét lại…' : 'Xác nhận sửa'}</button>
      </form>
    </details>
  )
}

export function AutoFixToggle({ on, site }: { on: boolean; site: string }) {
  const [, action, pending] = useActionState<AuditState, FormData>(notify(setAutoFix), null)
  return (
    <form action={action}>
      <input type="hidden" name="site" value={site} />
      <input type="hidden" name="on" value={on ? '0' : '1'} />
      <button disabled={pending} className={on ? btn : primary}>{pending ? 'Đang chạy…' : on ? 'Tắt Tự sửa' : 'Bật Tự sửa'}</button>
    </form>
  )
}

export function RevertButton({ id }: { id: string }) {
  const [, action, pending] = useActionState<AuditState, FormData>(notify(revertOverride), null)
  return (
    <form action={action} className="flex items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <button disabled={pending} className={btn}>Hoàn tác</button>
    </form>
  )
}

export function CheckInstallButton({ site }: { site: string }) {
  const [, action, pending] = useActionState<AuditState, FormData>(notify(checkInstall), null)
  return (
    <form action={action}>
      <input type="hidden" name="site" value={site} />
      <button disabled={pending} className={btn}>{pending ? 'Đang kiểm…' : 'Kiểm tra cài đặt'}</button>
    </form>
  )
}

/** Nút "Sửa tất cả": luôn hỏi xác nhận, nêu rõ các trang sẽ sửa. Danh sách trang thật do máy chủ lấy lại khi bấm. */
export function BatchFixButton({ site, code, label, paths, total }: { site: string; code: string; label: string; paths: string[]; total: number }) {
  const [, action, pending] = useActionState<AuditState, FormData>(notify(applyFixBatch), null)
  const more = total - paths.length
  const message = `Sửa "${label}" cho ${paths.length} trang?\n\n${paths.join('\n')}${more > 0 ? `\n... và ${more} trang nữa (làm ở đợt sau)` : ''}\n\nSửa theo hướng mở cho Google. Hoàn tác được cả đợt.`
  return (
    <form action={action}>
      <input type="hidden" name="site" value={site} />
      <input type="hidden" name="code" value={code} />
      <button disabled={pending} onClick={e => { if (!window.confirm(message)) e.preventDefault() }} className={primary}>
        {pending ? 'Đang sửa…' : `Sửa tất cả (${paths.length} trang)`}
      </button>
    </form>
  )
}

export function RefreshAppliedButton({ site }: { site: string }) {
  const [, action, pending] = useActionState<AuditState, FormData>(notify(refreshApplied), null)
  return (
    <form action={action}>
      <input type="hidden" name="site" value={site} />
      <button disabled={pending} className={btn} title="Dùng sau khi web được build và upload bản mới: các trang trở về bản gốc cho tới khi được làm mới">
        {pending ? 'Đang gửi…' : 'Làm mới các trang đã sửa'}
      </button>
    </form>
  )
}

export function RevertBatchButton({ batch, count }: { batch: string; count: number }) {
  const [, action, pending] = useActionState<AuditState, FormData>(notify(revertBatch), null)
  return (
    <form action={action}>
      <input type="hidden" name="batch" value={batch} />
      <button disabled={pending} onClick={e => { if (!window.confirm(`Hoàn tác cả đợt (${count} trang) về như cũ?`)) e.preventDefault() }} className={btn}>
        {pending ? 'Đang hoàn tác…' : 'Hoàn tác cả đợt'}
      </button>
    </form>
  )
}
