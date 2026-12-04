'use client'
import { useSearchParams } from 'next/navigation'
import { Suspense } from 'react'
import { createClient } from '@/lib/supabase/client'

function LoginForm() {
  const error = useSearchParams().get('error')

  async function signIn() {
    const supabase = createClient()
    await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${location.origin}/auth/callback`,
        queryParams: { hd: 'veagroup.global', prompt: 'select_account' }, // gợi ý tài khoản công ty
      },
    })
  }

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
      <p className="mb-6 mt-1 text-sm text-muted">Chỉ dành cho tài khoản <b>@veagroup.global</b>.</p>
      {error && (
        <p className="mb-4 rounded-lg bg-red-500/10 p-3 text-sm text-red-400">
          Đăng nhập không thành công. Hãy dùng email công ty.
        </p>
      )}
      <button onClick={signIn} className="w-full rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-white hover:opacity-90">
        Đăng nhập bằng Google
      </button>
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
