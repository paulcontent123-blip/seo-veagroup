'use client'
import { useActionState, useState } from 'react'
import { applyOverride, revertOverride, scanSite, type AuditState } from './actions'

const btn = 'rounded-lg border border-line px-3 py-1.5 text-xs hover:bg-line/50 disabled:opacity-50'
const primary = 'rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-60'

function Msg({ s }: { s: AuditState }) {
  if (s?.error) return <span role="alert" className="text-xs text-bad">{s.error}</span>
  if (s?.ok) return <span role="status" className="text-xs text-ok">{s.ok}</span>
  return null
}

export function ScanButton({ site, label = 'Quét', strong }: { site: string; label?: string; strong?: boolean }) {
  const [state, action, pending] = useActionState<AuditState, FormData>(scanSite, null)
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="site" value={site} />
      <button disabled={pending} className={strong ? primary : btn}>{pending ? 'Đang quét…' : label}</button>
      <Msg s={state} />
    </form>
  )
}

export function ApplyForm({ path, field, suggestion, original }: { path: string; field: 'title' | 'description'; suggestion: string; original: string | null }) {
  const [state, action, pending] = useActionState<AuditState, FormData>(applyOverride, null)
  const [value, setValue] = useState(suggestion)
  const max = field === 'title' ? 70 : 170
  return (
    <form action={action} className="mt-2 space-y-2 rounded-lg border border-line p-3">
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
        <Msg s={state} />
      </div>
    </form>
  )
}

export function RevertButton({ id }: { id: string }) {
  const [state, action, pending] = useActionState<AuditState, FormData>(revertOverride, null)
  return (
    <form action={action} className="flex items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <button disabled={pending} className={btn}>Hoàn tác</button>
      <Msg s={state} />
    </form>
  )
}
