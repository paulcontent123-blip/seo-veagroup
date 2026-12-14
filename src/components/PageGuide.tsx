// Một dòng nói trang này dùng để làm gì và khác trang kia thế nào; hiện ở đầu Alerts và Audit.
import Link from 'next/link'

const PAGES = {
  alerts: {
    icon: '⚡', what: 'Việc khẩn mới phát sinh: web đang chạy thì sập, chậm, clicks giảm hoặc tụt vị trí. Xử lý ngay, cảnh báo tự đóng khi đã ổn.',
    other: { href: '/audit', label: 'Toàn bộ việc cần cải thiện: Audit' },
  },
  audit: {
    icon: '✓', what: 'Toàn bộ việc cần cải thiện của mọi web: cảnh báo, lỗi quét trang, CTR, thứ hạng, thiếu số. Dùng khi lên kế hoạch sửa web.',
    other: { href: '/alerts', label: 'Chỉ việc khẩn: Alerts' },
  },
} as const

export function PageGuide({ here }: { here: keyof typeof PAGES }) {
  const p = PAGES[here]
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-accent/25 bg-accent/5 px-4 py-2.5 text-xs">
      <span aria-hidden className="text-accent">{p.icon}</span>
      <p className="min-w-0 flex-1 basis-72 text-muted">{p.what}</p>
      <Link href={p.other.href} className="font-semibold text-accent hover:underline">{p.other.label} →</Link>
    </div>
  )
}
