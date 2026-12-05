'use client'
import { useActionState, useState, useTransition } from 'react'
import { createUsers, resetPassword, setRole, setStatus, type CreateState, type SimpleState } from './actions'

const field = 'rounded-lg border border-line bg-bg2 px-3 py-2 text-sm outline-none focus:border-accent'
const btn = 'rounded-lg border border-line px-3 py-1.5 text-xs hover:bg-line/50 disabled:opacity-50'

export function CreateUsersForm() {
  const [state, action, pending] = useActionState<CreateState, FormData>(createUsers, null)
  const [shared, setShared] = useState(false)
  return (
    <form action={action} className="space-y-3 p-4">
      <label className="flex items-center gap-2 text-xs text-muted">
        <input type="checkbox" checked={shared} onChange={e => setShared(e.target.checked)} />
        Dùng chung một mật khẩu cho cả danh sách
      </label>
      {shared && (
        <input name="sharedPassword" type="password" autoComplete="new-password" placeholder="Mật khẩu chung (tối thiểu 10 ký tự)" className={`${field} w-full max-w-sm`} />
      )}
      <textarea
        name="text" required rows={5} spellCheck={false}
        placeholder={shared ? 'Mỗi email một dòng, hoặc cách nhau bằng dấu phẩy' : 'Mỗi dòng một tài khoản:\nten@veagroup.com, matkhau-ban-dau'}
        className={`${field} w-full font-mono`}
      />
      <div className="flex flex-wrap items-center gap-3">
        <select name="role" defaultValue="viewer" className={field}>
          <option value="viewer">Viewer (chỉ xem)</option>
          <option value="admin">Admin (toàn quyền)</option>
        </select>
        <button disabled={pending} className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60">
          {pending ? 'Đang tạo…' : 'Tạo tài khoản'}
        </button>
      </div>
      {state?.error && <p role="alert" className="text-sm text-bad">{state.error}</p>}
      {state?.results && (
        <ul className="space-y-1 text-sm">
          {state.results.map((r, i) => (
            <li key={i} className={r.ok ? 'text-ok' : 'text-bad'}>
              {r.ok ? '✓ Đã tạo ' : '✗ '}{r.email}{r.error ? ` — ${r.error}` : ''}
            </li>
          ))}
        </ul>
      )}
    </form>
  )
}

interface Member { id: string; email: string; role: string; status: string; mustChange: boolean; lastSignIn: string | null }

export function MemberRow({ m, isSelf }: { m: Member; isSelf: boolean }) {
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const [reset, setReset] = useState(false)
  const [rs, rAction, rPending] = useActionState<SimpleState, FormData>(resetPassword, null)

  const run = (f: () => Promise<SimpleState>) => start(async () => { const r = await f(); setMsg(r?.error ?? null) })
  const disabled = m.status === 'disabled'

  return (
    <>
      <tr className="border-t border-line">
        <td className="px-4 py-2">{m.email}{isSelf && <span className="ml-2 text-[11px] text-muted">(bạn)</span>}</td>
        <td className="px-2">
          <select value={m.role} disabled={pending} aria-label={`Vai trò của ${m.email}`}
            onChange={e => run(() => setRole(m.id, e.target.value))} className="rounded-md border border-line bg-bg2 px-2 py-1 text-xs">
            <option value="viewer">Viewer</option>
            <option value="admin">Admin</option>
          </select>
        </td>
        <td className="px-2"><span className={disabled ? 'text-bad' : 'text-ok'}>{disabled ? 'Vô hiệu hóa' : 'Hoạt động'}</span></td>
        <td className="px-2 text-muted">{m.lastSignIn ?? 'Chưa đăng nhập'}</td>
        <td className="px-2 text-muted">{m.mustChange ? 'Phải đổi' : 'Đã đổi'}</td>
        <td className="space-x-2 whitespace-nowrap px-4 text-right">
          {!isSelf && <button className={btn} onClick={() => setReset(v => !v)}>Đặt lại mật khẩu</button>}
          {!isSelf && (
            <button className={btn} disabled={pending} onClick={() => run(() => setStatus(m.id, disabled ? 'active' : 'disabled'))}>
              {disabled ? 'Kích hoạt lại' : 'Vô hiệu hóa'}
            </button>
          )}
        </td>
      </tr>
      {(msg || reset) && (
        <tr className="bg-bg2/50">
          <td colSpan={6} className="px-4 py-2">
            {msg && <p role="alert" className="text-sm text-bad">{msg}</p>}
            {reset && (
              <form action={rAction} className="flex flex-wrap items-center gap-2">
                <input type="hidden" name="userId" value={m.id} />
                <input name="password" type="password" required autoComplete="new-password" placeholder="Mật khẩu mới (tối thiểu 10 ký tự)" className={`${field} w-72`} />
                <button disabled={rPending} className={btn}>{rPending ? 'Đang lưu…' : 'Lưu mật khẩu mới'}</button>
                {rs?.error && <span role="alert" className="text-sm text-bad">{rs.error}</span>}
                {rs?.ok && <span className="text-sm text-ok">Đã đặt lại. Người dùng phải đổi ở lần đăng nhập kế.</span>}
              </form>
            )}
          </td>
        </tr>
      )}
    </>
  )
}
