'use client'
// Khối "Quản lý Domain" theo giao diện demo: tách Đã deploy / Chưa deploy, thêm domain ngay trong khối.
import Link from 'next/link'
import { useActionState, useState, useTransition } from 'react'
import { withToast } from '@/components/toast'
import { addDomain, setDeployed, setDomainStatus, updateDomain, type DomainState } from './actions'

const field = 'w-full rounded-lg border border-line bg-bg px-3 py-2 text-xs outline-none focus:border-accent'
const label = 'mb-1 block text-[11px] font-bold uppercase tracking-wide text-faint'
const btn = 'rounded-md border border-line bg-bg2 px-2 py-0.5 text-[11px] text-muted hover:border-accent hover:text-accent disabled:opacity-50'
const primary = 'rounded-md bg-accent px-3.5 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-60'

export interface Group { id: string; name: string }
export interface DomainItem {
  id: string; hostname: string; displayName: string; groupId: string; groupName: string
  gsc: string; override: 'auto' | 'yes' | 'no'; archived: boolean
  deployed: boolean; hasData: boolean; unreachable: boolean
}

const GroupSelect = ({ groups, value }: { groups: Group[]; value?: string }) => (
  <select name="groupId" required defaultValue={value ?? ''} className={field} aria-label="Nhóm">
    <option value="" disabled>Chọn nhóm…</option>
    {groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
  </select>
)

function AddForm({ groups, onClose }: { groups: Group[]; onClose: () => void }) {
  // Giữ nội dung đã gõ khi lỗi; chỉ đóng khi thêm thành công.
  const [values, setValues] = useState({ hostname: '', displayName: '', gsc: '' })
  const [, action, pending] = useActionState<DomainState, FormData>(async (prev, fd) => {
    const r = await withToast(() => addDomain(prev, fd))
    if (r?.ok) onClose()
    return r
  }, null)
  const bind = (k: keyof typeof values) => ({ name: k, value: values[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setValues(v => ({ ...v, [k]: e.target.value })) })
  return (
    <form action={action} className="mb-3.5 space-y-2 rounded-lg border border-line bg-bg p-3">
      <p className="text-xs font-semibold text-ok">➕ Thêm domain mới vào hệ thống</p>
      <p className="text-[11px] text-faint">Domain mới nằm ở mục Chưa deploy cho đến khi kiểm tra thấy web truy cập được (bấm Sync).</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <input {...bind('hostname')} required autoFocus placeholder="example.com" aria-label="Website" className={field} />
        <GroupSelect groups={groups} />
        <input {...bind('displayName')} required maxLength={80} placeholder="Tên hiển thị" aria-label="Tên hiển thị" className={field} />
        <input {...bind('gsc')} placeholder="Property GSC (tùy chọn)" aria-label="Property GSC" className={field} />
      </div>
      <div className="flex gap-2">
        <button disabled={pending} className={primary}>{pending ? 'Đang thêm…' : 'Thêm vào hệ thống'}</button>
        <button type="button" onClick={onClose} className={`${btn} px-3.5 py-1.5 text-xs`}>Huỷ</button>
      </div>
    </form>
  )
}

function Row({ d, groups }: { d: DomainItem; groups: Group[] }) {
  const [editing, setEditing] = useState(false)
  const [pending, start] = useTransition()
  const [, action, saving] = useActionState<DomainState, FormData>(async (prev, fd) => {
    const r = await withToast(() => updateDomain(prev, fd))
    if (r?.ok) setEditing(false)
    return r
  }, null)
  const run = (f: () => Promise<DomainState>) => start(async () => { await withToast(f) })

  const badge = d.override !== 'auto' ? { text: 'Thủ công', cls: 'bg-warn/10 text-warn' }
    : d.unreachable ? { text: 'Không truy cập được', cls: 'bg-bad/10 text-bad' }
      : d.deployed ? { text: 'Uptime ✓', cls: 'bg-accent/15 text-accent' }
        : { text: 'Chưa deploy', cls: 'bg-warn/10 text-warn' }

  return (
    <li className={`rounded-md px-2.5 py-1.5 ${d.archived ? 'bg-bg opacity-60' : d.deployed ? 'border border-ok/15 bg-ok/5' : 'bg-bg'}`}>
      <div className="flex flex-wrap items-center gap-2.5">
        {d.archived ? <span className="text-[13px]">📦</span> : d.deployed ? <span className="text-[13px]">✅</span> : (
          <input type="checkbox" disabled={pending} checked={false} title="Đánh dấu đã live" aria-label={`Đánh dấu ${d.hostname} đã live`}
            onChange={() => run(() => setDeployed(d.id, 'yes'))} className="accent-[var(--ok)]" />
        )}
        <div className="min-w-0 flex-1">
          <Link href={`/domains/${d.hostname}`} className="text-xs font-medium hover:text-accent">{d.hostname}</Link>
          <span className="ml-2 text-[10px] text-faint">{d.groupName}</span>
        </div>
        {!d.archived && <span className={`rounded-lg px-1.5 py-0.5 text-[10px] ${badge.cls}`}>{badge.text}</span>}
        {!d.archived && d.override !== 'auto' && <button disabled={pending} onClick={() => run(() => setDeployed(d.id, 'auto'))} className={btn} title="Trở về tự động phát hiện">Tự động</button>}
        {!d.archived && d.deployed && d.override === 'auto' && <button disabled={pending} onClick={() => run(() => setDeployed(d.id, 'no'))} className={btn} title="Đánh dấu chưa deploy">↩</button>}
        {!d.archived && <button onClick={() => setEditing(v => !v)} className={btn}>{editing ? 'Đóng' : 'Sửa'}</button>}
        <button disabled={pending} className={btn} onClick={() => {
          if (!d.archived && !confirm(`Lưu trữ ${d.hostname}?\n\nWebsite sẽ ẩn khỏi mọi trang và không được đồng bộ. Dữ liệu vẫn giữ, khôi phục được.`)) return
          run(() => setDomainStatus(d.id, d.archived ? 'active' : 'archived'))
        }}>{d.archived ? 'Khôi phục' : 'Lưu trữ'}</button>
      </div>
      {editing && (
        <form action={action} className="mt-2 grid gap-2 border-t border-line pt-2 sm:grid-cols-3">
          <input type="hidden" name="id" value={d.id} />
          <input type="hidden" name="deployed" value={d.override} />
          <div><label className={label}>Tên hiển thị</label><input name="displayName" required maxLength={80} defaultValue={d.displayName} className={field} /></div>
          <div><label className={label}>Nhóm</label><GroupSelect groups={groups} value={d.groupId} /></div>
          <div><label className={label}>Property GSC</label><input name="gsc" defaultValue={d.gsc} className={field} /></div>
          <div className="sm:col-span-3"><button disabled={saving} className={primary}>{saving ? 'Đang lưu…' : 'Lưu'}</button></div>
        </form>
      )}
    </li>
  )
}

export function DomainManager({ domains, groups }: { domains: DomainItem[]; groups: Group[] }) {
  const [adding, setAdding] = useState(false)
  const active = domains.filter(d => !d.archived)
  const deployed = active.filter(d => d.deployed)
  const rest = active.filter(d => !d.deployed)
  const archived = domains.filter(d => d.archived)
  const list = (items: DomainItem[]) => <ul className="grid gap-[3px]">{items.map(d => <Row key={`${d.id}|${d.override}|${d.archived}`} d={d} groups={groups} />)}</ul>

  return (
    <section className="rounded-xl border border-ok/25 bg-card p-[18px]">
      <div className="mb-3.5 flex items-center justify-between gap-3">
        <div>
          <h2 className="text-[13px] font-bold">🌐 Quản lý Domain</h2>
          <p className="text-[11px] text-faint">Đã deploy = website truy cập được · Chưa deploy nằm riêng bên dưới</p>
        </div>
        <button type="button" aria-expanded={adding} onClick={() => setAdding(v => !v)} className={`${btn} px-2.5 py-1 text-ok`}>+ Thêm domain mới</button>
      </div>

      {/* Form ngay dưới nút bấm, không đẩy xuống cuối thẻ (danh sách có thể dài hàng chục dòng). */}
      {adding && <AddForm groups={groups} onClose={() => setAdding(false)} />}

      <div className="mb-3.5">
        <div className="mb-2 flex items-center gap-1.5">
          <span className="text-[11px] font-bold text-ok">✅ Đã deploy</span>
          <span className="rounded-lg bg-ok/10 px-1.5 text-[10px] text-ok">{deployed.length} domains</span>
          <span className="ml-auto text-[10px] text-faint">Theo kiểm tra thực tế</span>
        </div>
        {deployed.length ? list(deployed) : <p className="px-2.5 py-1.5 text-[11px] text-faint">Chưa có domain nào. Bấm Sync để kiểm tra.</p>}
      </div>

      <div className="border-t border-line pt-3">
        <div className="mb-2 flex items-center gap-1.5">
          <span className="text-[11px] font-bold text-warn">⏳ Chưa deploy</span>
          <span className="rounded-lg bg-warn/10 px-1.5 text-[10px] text-warn">{rest.length} domains</span>
          <span className="ml-auto text-[10px] text-faint">Tick để đánh dấu đã live</span>
        </div>
        {rest.length ? list(rest) : <p className="px-2.5 py-1.5 text-[11px] text-faint">Tất cả domain đã deploy.</p>}
      </div>

      {archived.length > 0 && (
        <details className="mt-3 border-t border-line pt-3">
          <summary className="cursor-pointer text-[11px] font-bold text-faint">📦 Đã lưu trữ ({archived.length})</summary>
          <div className="mt-2">{list(archived)}</div>
        </details>
      )}
    </section>
  )
}
