'use client'
import { usePathname } from 'next/navigation'
import { useState, useTransition } from 'react'
import { syncNow, type SyncState } from '@/app/(dashboard)/sync-action'
import { GROUPS } from '@/lib/catalog'

const TITLES: [string, string][] = [
  ['/alerts', 'Cảnh báo'], ['/audit', 'SEO Audit'], ['/ga4', 'GA4 Analytics'], ['/keywords', 'Keywords & Uptime'],
  ['/competitors', 'Competitor Research'], ['/settings/users', 'Người dùng'], ['/settings', 'Settings'], ['/tasks', 'Việc cần làm'],
]

function titleOf(path: string): string {
  if (path === '/') return 'Overview'
  if (path === '/domains') return 'Tất cả Domains'
  if (path.startsWith('/domains/')) return 'Chi tiết Domain'
  if (path.startsWith('/groups/')) return GROUPS.find(g => path === `/groups/${g.slug}`)?.name ?? 'Nhóm domain'
  return TITLES.find(([p]) => path === p || path.startsWith(p + '/'))?.[1] ?? 'VEA SEO'
}

const btn = 'h-7 rounded-md border border-line bg-bg px-3 text-xs font-semibold text-muted hover:border-accent hover:text-accent disabled:opacity-60'

function ThemeToggle() {
  const toggle = () => {
    const root = document.documentElement
    const dark = root.dataset.theme ? root.dataset.theme === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches
    root.dataset.theme = dark ? 'light' : 'dark'
    try { localStorage.setItem('theme', root.dataset.theme) } catch { /* trình duyệt chặn lưu trữ: chỉ đổi cho phiên này */ }
  }
  return <button type="button" onClick={toggle} className={`${btn} w-7 px-0 text-sm`} title="Đổi giao diện sáng/tối" aria-label="Đổi giao diện sáng/tối">☀</button>
}

export function Topbar({ canSync }: { canSync: boolean }) {
  const path = usePathname()
  const [state, setState] = useState<SyncState>(null)
  const [pending, start] = useTransition()
  return (
    <div className="sticky top-0 z-30 flex h-[50px] items-center gap-3 border-b border-line bg-bg2 px-5">
      <div className="truncate text-sm font-bold">{titleOf(path)}</div>
      <div className="ml-auto flex items-center gap-2">
        {state?.error && <span role="alert" className="max-w-xs truncate text-xs text-bad" title={state.error}>{state.error}</span>}
        {state?.ok && <span role="status" className="hidden text-xs text-ok sm:inline">{state.ok}</span>}
        {canSync && (
          <button type="button" disabled={pending} className={btn} title="Đồng bộ dữ liệu và kiểm tra các website"
            onClick={() => { setState(null); start(async () => setState(await syncNow())) }}>
            {pending ? 'Đang đồng bộ…' : '↻ Sync'}
          </button>
        )}
        <ThemeToggle />
      </div>
    </div>
  )
}
