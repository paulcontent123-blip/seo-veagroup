import Link from 'next/link'
import { fmtDateTime } from '@/lib/format'
import { isOverdue, type LastRun, type ScanSchedule } from '@/lib/jobs/seo-schedule'

const count = (n: number | null) => n ?? 'chưa đếm được'

/** Dòng kết quả của lịch quét tự động ở trang Audit (thay đổi 029); thành cảnh báo khi lịch ngừng chạy. */
export function ScanRunLine({ schedule, last, now }: { schedule: ScanSchedule; last: LastRun | null; now: number }) {
  const b = last?.batch
  const overdue = isOverdue(last, schedule, now)
  const cycle = schedule.paused ? 'đang tạm dừng' : `chu kỳ ${schedule.everyDays} ngày`
  return (
    <div className={`rounded-lg border px-4 py-2 text-xs ${overdue ? 'border-bad/40 bg-bad/10' : 'border-line bg-card'}`}>
      {overdue && <p className="font-semibold text-bad">Lịch quét tự động đã ngừng chạy: lần gần nhất là {fmtDateTime(last!.checkedAt)}. Cần kiểm lịch vea-seo-scan trong Supabase.</p>}
      <p className="text-muted">
        <b className="text-fg">Quét tự động</b> ({cycle}, <Link href="/settings#lich-quet" className="text-accent hover:underline">đổi ở Settings</Link>):{' '}
        {!b ? (!last ? 'chưa chạy lần nào.' : last.broken ? 'chưa có dữ liệu đợt quét.' : 'chưa có web nào đến hạn.') : <>
          {fmtDateTime(b.at)} · <b className="text-fg">{b.scanned}/{b.due} web</b> · {count(b.opened)} lỗi mới, <span className={b.fixed === null ? '' : 'text-ok'}>{count(b.fixed)} đã sửa</span>, <span className={b.reopened ? 'text-bad' : ''}>{count(b.reopened)} quay lại</span>
          {b.autoFixed > 0 && ` · hệ thống tự sửa ${b.autoFixed} trang`}{b.left > 0 && ` · ${b.left} web để đêm sau vì hết thời gian`}
        </>}
      </p>
      {!!b?.failed.length && <p className="text-warn">Quét hỏng, sẽ thử lại đêm sau: {b.failed.map(f => `${f.site} (${f.error})`).join('; ')}</p>}
      {!!b?.reverted.length && <p className="text-bad">Tự sửa đã hoàn tác và tự tắt ở: {b.reverted.map(r => r.site).join(', ')}</p>}
    </div>
  )
}
