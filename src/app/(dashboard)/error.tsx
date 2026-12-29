'use client'

// Hiện khi một trang tải lỗi (ví dụ không kết nối được Supabase). Thanh bên và thanh trên vẫn giữ.
// Không hiện message hay stack: chỉ có mã digest để đối chiếu với log máy chủ.
import { useRouter } from 'next/navigation'
import { useTransition } from 'react'
import { Panel } from '@/components/ui'

export default function DashboardError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  // refresh() hỏi lại máy chủ để lấy dữ liệu mới; chỉ reset() thì dựng lại đúng cây đã lỗi.
  const retry = () => start(() => { router.refresh(); reset() })

  return (
    <div role="alert">
      <Panel>
        <div className="space-y-3 px-4 py-10 text-center">
          <h1 className="text-lg font-bold">Không tải được trang</h1>
          <p className="text-sm text-muted">Có thể máy chủ dữ liệu đang không kết nối được. Đợi một lát rồi bấm “Thử lại”.</p>
          <button type="button" onClick={retry} disabled={pending}
            className="rounded-lg border border-accent bg-accent/15 px-4 py-2 text-sm font-semibold text-accent hover:bg-accent/25 disabled:opacity-60">
            {pending ? 'Đang thử lại…' : 'Thử lại'}
          </button>
          {error.digest && <p className="text-[11px] text-faint">Mã lỗi: {error.digest}</p>}
        </div>
      </Panel>
    </div>
  )
}
