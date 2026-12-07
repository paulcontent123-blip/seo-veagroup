'use client'
import { useEffect, useState } from 'react'

type Kind = 'success' | 'error'
interface Toast { id: number; kind: Kind; message: string }
const EVENT = 'app:toast'

/** Hiện thông báo góc màn hình. Gọi được cả khi component gọi nó đã bị gỡ (ví dụ dòng vừa hoàn tác biến mất). */
export function toast(message: string, kind: Kind = 'success') {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { message, kind } }))
}

/** Chạy server action và báo kết quả { ok?, error? } bằng thông báo. */
export async function withToast<T extends { ok?: unknown; error?: string } | null>(run: () => Promise<T>, okMessage?: string): Promise<T | null> {
  try {
    const r = await run()
    if (r?.error) toast(r.error, 'error')
    else if (r?.ok) toast(typeof r.ok === 'string' ? r.ok : okMessage ?? 'Đã lưu')
    return r
  } catch {
    toast('Không thực hiện được. Kiểm tra kết nối rồi thử lại.', 'error')
    return null
  }
}

export function Toaster() {
  const [items, setItems] = useState<Toast[]>([])
  const close = (id: number) => setItems(list => list.filter(t => t.id !== id))

  useEffect(() => {
    let seq = 0
    const onToast = (e: Event) => {
      const { message, kind } = (e as CustomEvent<{ message: string; kind: Kind }>).detail
      const id = ++seq
      setItems(list => [...list.slice(-3), { id, kind, message }])
      setTimeout(() => setItems(list => list.filter(t => t.id !== id)), kind === 'error' ? 8000 : 4500) // lỗi hiện lâu hơn để kịp đọc
    }
    window.addEventListener(EVENT, onToast)
    return () => window.removeEventListener(EVENT, onToast)
  }, [])

  return (
    <div aria-live="polite" className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-2">
      {items.map(t => (
        <div key={t.id} role={t.kind === 'error' ? 'alert' : 'status'}
          className={`toast pointer-events-auto flex items-start gap-3 rounded-xl border border-line border-l-4 bg-card px-3 py-3 shadow-lg ${t.kind === 'error' ? 'border-l-bad' : 'border-l-ok'}`}>
          <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-bold text-white ${t.kind === 'error' ? 'bg-bad' : 'bg-ok'}`}>
            {t.kind === 'error' ? '!' : '✓'}
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-semibold">{t.kind === 'error' ? 'Có lỗi' : 'Thành công'}</div>
            <div className="break-words text-xs text-muted">{t.message}</div>
          </div>
          <button type="button" onClick={() => close(t.id)} aria-label="Đóng thông báo" className="text-faint hover:text-fg">✕</button>
        </div>
      ))}
    </div>
  )
}
