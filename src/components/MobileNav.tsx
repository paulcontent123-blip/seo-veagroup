'use client'
// Menu cho màn hình nhỏ (dưới md): nút ☰ trên thanh trên cùng, bấm mở ngăn trượt từ trái.
import { usePathname } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { NavBody, type NavProps } from '@/components/Sidebar'

export function MobileNav(props: NavProps) {
  const path = usePathname()
  // Nhớ trang lúc mở: đổi trang thì `open` tự về false, không cần effect để đóng.
  const [openAt, setOpenAt] = useState<string | null>(null)
  const open = openAt === path
  const button = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLElement>(null)

  const close = useCallback((refocus: boolean) => {
    setOpenAt(null)
    if (refocus) button.current?.focus()
  }, [])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(true) }
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'   // khóa cuộn nền khi ngăn đang mở
    panel.current?.focus()
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [open, close])

  return (
    <>
      <button ref={button} type="button" aria-label="Mở menu" aria-expanded={open} aria-controls="mobile-nav"
        onClick={() => setOpenAt(path)}
        className="grid h-7 w-7 shrink-0 place-items-center rounded-md border border-line bg-bg text-sm text-muted hover:border-accent hover:text-accent md:hidden">☰</button>
      {/* Vẽ ra body để không bị thanh trên cùng (sticky, z-30) giới hạn thứ tự lớp. */}
      {open && createPortal(
        <div className="no-print fixed inset-0 z-50 md:hidden">
          <div className="absolute inset-0 bg-black/40" aria-hidden onClick={() => close(true)} />
          <nav id="mobile-nav" ref={panel} tabIndex={-1} aria-label="Menu chính"
            onClick={e => { if ((e.target as HTMLElement).closest('a')) close(false) }}
            className="absolute inset-y-0 left-0 flex w-[260px] max-w-[85vw] flex-col overflow-y-auto border-r border-line bg-bg2 shadow-2xl outline-none">
            <NavBody {...props} />
          </nav>
        </div>,
        document.body,
      )}
    </>
  )
}
