'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { GROUPS } from '@/lib/catalog'
import { TASKS_ENABLED } from '@/lib/features'

const item = (href: string, label: string, ico: string) => ({ href, label, ico })

const SECTIONS = [
  { title: 'Tổng quan', items: [item('/', 'Overview', '◈'), item('/alerts', 'Alerts', '⚡'), ...(TASKS_ENABLED ? [item('/tasks', 'Việc cần làm', '☑')] : [])] },
  {
    title: 'Domains',
    items: [item('/domains', 'Tất cả', '⊞'),
      ...GROUPS.map(g => item(`/groups/${g.slug}`, g.name, '◉'))],
  },
  { title: 'Phân tích', items: [item('/audit', 'SEO Audit', '✓'), item('/ga4', 'GA4 Analytics', '◎'), item('/keywords', 'Keywords & Uptime', '⌕'), item('/competitors', 'Competitor', '⚔')] },
  { title: 'Hệ thống', items: [item('/settings', 'Settings', '⚙')] },
]

export function Sidebar({ domainCount, alertCount, hasCritical, taskCount, userLabel, isAdmin, canSignOut }: { domainCount: number; alertCount: number; hasCritical: boolean; taskCount: number; userLabel: string; isAdmin: boolean; canSignOut: boolean }) {
  const path = usePathname()
  const active = (href: string) => (href === '/' ? path === '/' : path === href || path.startsWith(href + '/'))

  return (
    <nav className="sticky top-0 hidden h-screen w-[230px] shrink-0 flex-col overflow-y-auto border-r border-line bg-bg2 md:flex">
      <div className="flex items-center gap-3 px-4 py-4">
        <div className="grid h-8 w-8 place-items-center rounded-lg bg-accent font-bold text-white">V</div>
        <div>
          <div className="text-[13px] font-bold">VEA SEO</div>
          <div className="text-[10px] text-faint">Growth Dashboard</div>
        </div>
      </div>
      <div className="flex-1 space-y-4 px-2 pb-4">
        {SECTIONS.map(s => ({
          ...s,
          items: s.title === 'Hệ thống' && isAdmin ? [...s.items, item('/settings/users', 'Người dùng', '☺')] : s.items,
        })).map(s => (
          <div key={s.title}>
            <div className="px-2 pb-1 text-[10px] font-bold uppercase tracking-[.08em] text-faint">{s.title}</div>
            {s.items.map(i => (
              <Link
                key={i.href} href={i.href}
                className={`flex items-center gap-2 rounded-lg px-2 py-[7px] text-xs font-medium ${active(i.href) ? 'bg-accent/10 text-accent' : 'text-muted hover:bg-line/50 hover:text-fg'}`}
              >
                <span className="w-4 text-center text-sm">{i.ico}</span>
                <span className="flex-1 truncate">{i.href === '/domains' ? `${i.label} (${domainCount})` : i.label}</span>
                {i.href === '/alerts' && alertCount > 0 && (
                  <span className={`rounded-full px-1.5 text-[10px] font-bold text-white ${hasCritical ? 'bg-bad' : 'bg-warn'}`}
                    title={`${alertCount} cảnh báo Critical/High đang mở`}>{alertCount}</span>
                )}
                {i.href === '/tasks' && taskCount > 0 && (
                  <span className="rounded-full bg-accent px-1.5 text-[10px] font-bold text-white" title="Việc đang mở của bạn">{taskCount}</span>
                )}
              </Link>
            ))}
          </div>
        ))}
      </div>
      <div className="space-y-1.5 border-t border-line px-4 py-3 text-xs text-muted">
        <div className="truncate" title={userLabel}>{userLabel}</div>
        {canSignOut && (
          <div className="flex items-center gap-3">
            <Link href="/account/password" className="hover:text-fg">Đổi mật khẩu</Link>
            <form action="/auth/signout" method="post"><button className="hover:text-fg">Đăng xuất</button></form>
          </div>
        )}
      </div>
    </nav>
  )
}
