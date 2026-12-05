'use client'
import { useSearchParams } from 'next/navigation'
import { Suspense, useActionState } from 'react'
import { signIn, type LoginState } from './actions'

function LoginForm() {
  const reason = useSearchParams().get('error')
  const [state, action, pending] = useActionState<LoginState, FormData>(signIn, null)
  const error = state?.error ?? (reason === 'disabled' ? 'Tài khoản đã bị vô hiệu hóa. Hãy liên hệ quản trị viên.' : null)
  const input = 'w-full rounded-lg border border-line bg-bg2 px-3 py-2 text-sm outline-none focus:border-accent'

  return (
    <div className="w-full max-w-sm rounded-xl border border-line bg-card p-8">
      <div className="mb-6 flex items-center gap-3">
        <div className="grid h-9 w-9 place-items-center rounded-lg bg-accent font-bold text-white">V</div>
        <div>
          <div className="font-bold">VEA SEO</div>
          <div className="text-xs text-muted">Growth Dashboard</div>
        </div>
      </div>
      <h1 className="text-xl font-bold">Đăng nhập</h1>
      <p className="mb-5 mt-1 text-sm text-muted">Tài khoản do quản trị viên cấp. Chưa có tài khoản? Hãy liên hệ quản trị viên.</p>
      {error && <p role="alert" className="mb-4 rounded-lg bg-red-500/10 p-3 text-sm text-red-400">{error}</p>}
      <form action={action} className="space-y-3">
        <label className="block text-xs font-semibold text-muted">Email
          <input name="email" type="email" required autoComplete="username" autoFocus className={`${input} mt-1`} />
        </label>
        <label className="block text-xs font-semibold text-muted">Mật khẩu
          <input name="password" type="password" required autoComplete="current-password" className={`${input} mt-1`} />
        </label>
        <button disabled={pending} className="w-full rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60">
          {pending ? 'Đang đăng nhập…' : 'Đăng nhập'}
        </button>
      </form>
    </div>
  )
}

export default function LoginPage() {
  return (
    <main className="grid min-h-screen place-items-center p-4">
      <Suspense><LoginForm /></Suspense>
    </main>
  )
}
