'use client'

// Bắt lỗi của layout dashboard (error.tsx cùng cấp layout không bắt được). Lúc này chưa có thanh bên.
import DashboardError from './(dashboard)/error'

export default function RootError(props: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="mx-auto max-w-xl p-4 pt-16 md:p-6 md:pt-24">
      <DashboardError {...props} />
    </main>
  )
}
