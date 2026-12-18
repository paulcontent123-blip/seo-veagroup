'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { AlertBadge } from '@/components/AlertBadge'
import { GROUPS } from '@/lib/catalog'
import type { BadgeAlert } from '@/lib/seen-alerts'
import { TASKS_ENABLED } from '@/lib/features'

const item = (href: string, label: string, ico: string) => ({ href, label, ico })

const SECTIONS = [
  { title: 'Tổng quan', items: [item('/', 'Overview', '◈'), item('/alerts', 'Alerts', '⚡'), ...(TASKS_ENABLED ? [item('/tasks', 'Việc cần làm', '☑')] : [])] },
  {
    title: 'Domains',
    items: [item('/domains', 'Tất cả', '⊞'),
      ...GROUPS.map(g => item(`/groups/${g.slug}`, g.name, '◉'))],
  },
  { title: 'Phân tích', items: [item('/audit', 'Audit', '✓'), item('/ga4', 'GA4 Analytics', '◎'), item('/keywords', 'Keywords & Uptime', '⌕'), item('/competitors', 'Competitor', '⚔')] },
  { title: 'Hệ thống', items: [item('/settings', 'Settings', '⚙')] },
]

/** "admin@veagroup.com" → tên "Admin", chữ đại diện "A". */
function UserChip({ label, role }: { label: string; role: string }) {
  const local = label.split('@')[0]
  const name = local.charAt(0).toUpperCase() + local.slice(1)
  return (
    <>
      <span className="grid h-[26px] w-[26px] shrink-0 place-items-center rounded-full bg-accent text-[10px] font-bold text-white">{name.charAt(0)}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs font-semibold">{name}</span>
        <span className="block text-[10px] text-faint">{role}</span>
      </span>
    </>
  )
}

export interface NavProps { domainCount: number; urgentAlerts: BadgeAlert[]; taskCount: number; userLabel: string; isAdmin: boolean; canSignOut: boolean }

/** Thanh bên cho màn hình từ md trở lên. Màn hình nhỏ dùng MobileNav, cùng NavBody nên hai bên luôn giống nhau. */
export function Sidebar(props: NavProps) {
  return (
    <nav aria-label="Menu chính" className="sticky top-0 hidden h-screen w-[230px] shrink-0 flex-col overflow-y-auto border-r border-line bg-bg2 md:flex">
      <NavBody {...props} />
    </nav>
  )
}

/** Nội dung menu: logo, các mục, chân người dùng. Dùng chung cho Sidebar và MobileNav. */
export function NavBody({ domainCount, urgentAlerts, taskCount, userLabel, isAdmin, canSignOut }: NavProps) {
  const path = usePathname()
  const active = (href: string) => (href === '/' ? path === '/' : path === href || path.startsWith(href + '/'))

  return (
    <>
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
                {i.href === '/alerts' && <AlertBadge alerts={urgentAlerts} user={userLabel} />}
                {i.href === '/tasks' && taskCount > 0 && (
                  <span className="rounded-full bg-accent px-1.5 text-[10px] font-bold text-white" title="Việc đang mở của bạn">{taskCount}</span>
                )}
              </Link>
            ))}
          </div>
        ))}
      </div>
      {/* Chân thanh bên theo demo: ảnh đại diện, tên, vai trò. Bấm để mở Đổi mật khẩu / Đăng xuất. */}
      <div className="border-t border-line px-[7px] py-2.5">
        {canSignOut ? (
          <details key={path} className="group relative">
            <summary className="flex cursor-pointer list-none items-center gap-2 rounded-md px-[9px] py-[7px] hover:bg-line/50 [&::-webkit-details-marker]:hidden">
              <UserChip label={userLabel} role={isAdmin ? 'Admin' : 'Viewer'} />
              <span aria-hidden className="text-[10px] text-faint transition-transform group-open:rotate-180">▲</span>
            </summary>
            <div className="absolute inset-x-0 bottom-full z-40 mb-1 rounded-lg border border-line bg-card p-1 shadow-lg">
              <div className="truncate border-b border-line px-2.5 py-1.5 text-[11px] text-faint" title={userLabel}>{userLabel}</div>
              <Link href="/account/password" className="block rounded-md px-2.5 py-1.5 text-xs text-muted hover:bg-line/50 hover:text-fg">🔑 Đổi mật khẩu</Link>
              <form action="/auth/signout" method="post">
                <button className="block w-full rounded-md px-2.5 py-1.5 text-left text-xs text-bad hover:bg-bad/10">⎋ Đăng xuất</button>
              </form>
            </div>
          </details>
        ) : (
          <div className="px-[9px] py-[7px] text-[11px] text-faint">{userLabel}</div>
        )}
      </div>
    </>
  )
}
