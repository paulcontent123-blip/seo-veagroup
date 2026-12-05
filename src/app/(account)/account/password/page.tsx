'use client'
import { useActionState } from 'react'
import { changePassword, type PwState } from './actions'

export default function PasswordPage() {
  const [state, action, pending] = useActionState<PwState, FormData>(changePassword, null)
  const input = 'w-full rounded-lg border border-line bg-bg2 px-3 py-2 text-sm outline-none focus:border-accent'
  return (
    <div className="w-full max-w-sm rounded-xl border border-line bg-card p-8">
      <h1 className="text-xl font-bold">Đổi mật khẩu</h1>
      <p className="mb-5 mt-1 text-sm text-muted">Tối thiểu 10 ký tự, không trùng email, không dùng mật khẩu phổ biến.</p>
      {state?.error && <p role="alert" className="mb-4 rounded-lg bg-red-500/10 p-3 text-sm text-red-400">{state.error}</p>}
      <form action={action} className="space-y-3">
        <label className="block text-xs font-semibold text-muted">Mật khẩu hiện tại
          <input name="current" type="password" required autoComplete="current-password" className={`${input} mt-1`} />
        </label>
        <label className="block text-xs font-semibold text-muted">Mật khẩu mới
          <input name="next" type="password" required minLength={10} autoComplete="new-password" className={`${input} mt-1`} />
        </label>
        <label className="block text-xs font-semibold text-muted">Nhập lại mật khẩu mới
          <input name="confirm" type="password" required minLength={10} autoComplete="new-password" className={`${input} mt-1`} />
        </label>
        <button disabled={pending} className="w-full rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60">
          {pending ? 'Đang lưu…' : 'Đổi mật khẩu'}
        </button>
      </form>
      <form action="/auth/signout" method="post" className="mt-4 text-center">
        <button className="text-xs text-muted hover:text-fg">Đăng xuất</button>
      </form>
    </div>
  )
}
