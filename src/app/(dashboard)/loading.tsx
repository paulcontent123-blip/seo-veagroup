// Khung hiện ngay khi bấm sang trang khác, trong lúc máy chủ đang lấy dữ liệu.
export default function Loading() {
  return (
    <div role="status" className="animate-pulse space-y-4">
      <span className="sr-only">Đang tải dữ liệu…</span>
      <div className="h-8 w-56 rounded-lg bg-line/70" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map(i => <div key={i} className="h-24 rounded-xl border border-line bg-card" />)}
      </div>
      <div className="h-72 rounded-xl border border-line bg-card" />
    </div>
  )
}
