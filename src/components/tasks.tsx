import { addDays, GSC_LAG_DAYS } from '@/lib/dates'
import { fmtDate, fmtNum, fmtPct, fmtPos } from '@/lib/format'
import { FINAL_DAYS, INTERIM_DAYS, VERDICT_LABEL, type Measurement, type Metrics } from '@/lib/tasks/measure'
import { isOverdue, STATUS_LABEL, type TaskStatus } from '@/lib/tasks/status'

const STATUS_CLS: Record<TaskStatus, string> = {
  open: 'bg-accent/15 text-accent', in_progress: 'bg-warn/15 text-warn', done: 'bg-ok/15 text-ok', cancelled: 'bg-line text-muted',
}
export const TaskStatusBadge = ({ s }: { s: TaskStatus }) => (
  <span className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${STATUS_CLS[s]}`}>{STATUS_LABEL[s]}</span>
)

export function DueLabel({ status, dueDate, today }: { status: TaskStatus; dueDate: string | null; today: string }) {
  if (!dueDate) return <span className="text-muted">–</span>
  const late = isOverdue({ status, dueDate }, today)
  return <span className={late ? 'font-semibold text-bad' : ''}>{fmtDate(dueDate)}{late ? ' · quá hạn' : ''}</span>
}

const VERDICT_CLS = { better: 'bg-ok/15 text-ok', neutral: 'bg-line text-muted', worse: 'bg-bad/15 text-bad' } as const

function Row({ label, a, b, pct, invert }: { label: string; a: string; b: string; pct: number | null; invert?: boolean }) {
  const good = pct === null || Math.abs(pct) < 0.05 ? null : invert ? pct < 0 : pct > 0
  return (
    <tr className="border-t border-line/60">
      <td className="py-1.5 pr-2 text-muted">{label}</td>
      <td className="tabular py-1.5 text-right">{a}</td>
      <td className="tabular py-1.5 text-right">{b}</td>
      <td className={`tabular py-1.5 pl-2 text-right ${good === null ? 'text-muted' : good ? 'text-ok' : 'text-bad'}`}>
        {pct === null ? '–' : `${pct > 0 ? '+' : ''}${pct.toFixed(1).replace('.', ',')}%`}
      </td>
    </tr>
  )
}

function MetricsTable({ m }: { m: Metrics }) {
  return (
    <table className="mt-2 w-full text-xs">
      <thead><tr className="text-left text-[10px] uppercase tracking-wide text-muted">
        <th className="font-semibold">Chỉ số</th><th className="text-right font-semibold">Trước</th>
        <th className="text-right font-semibold">Sau</th><th className="text-right font-semibold">Đổi</th>
      </tr></thead>
      <tbody>
        <Row label="Clicks" a={fmtNum(m.before.clicks)} b={fmtNum(m.after.clicks)} pct={m.clicksPct} />
        <Row label="Impressions" a={fmtNum(m.before.impressions)} b={fmtNum(m.after.impressions)} pct={m.impressionsPct} />
        <Row label="CTR" a={fmtPct(m.before.ctr)} b={fmtPct(m.after.ctr)} pct={m.ctrPct} />
        <tr className="border-t border-line/60">
          <td className="py-1.5 pr-2 text-muted">Vị trí TB</td>
          <td className="tabular py-1.5 text-right">{fmtPos(m.before.position)}</td>
          <td className="tabular py-1.5 text-right">{fmtPos(m.after.position)}</td>
          <td className={`tabular py-1.5 pl-2 text-right ${Math.abs(m.positionDelta) < 0.05 ? 'text-muted' : m.positionDelta < 0 ? 'text-ok' : 'text-bad'}`}>
            {m.positionDelta > 0 ? '+' : ''}{m.positionDelta.toFixed(1).replace('.', ',')} bậc
          </td>
        </tr>
      </tbody>
    </table>
  )
}

const CAVEAT = 'So sánh trước/sau theo domain, không chứng minh nhân quả (mùa vụ, thay đổi thuật toán Google, nhiều việc cùng lúc đều có thể ảnh hưởng).'

/**
 * Kết quả đo của một việc đã xong. Luôn kèm lưu ý trung thực.
 * `doneOn` và `dataEnd` để giải thích độ trễ: hệ thống đếm số ngày CÓ DỮ LIỆU sau ngày sửa,
 * mà dữ liệu Search Console luôn trễ vài ngày so với hôm nay.
 */
export function MeasurementView({ m, mock, doneOn, dataEnd }: { m: Measurement; mock?: boolean; doneOn: string; dataEnd: string }) {
  const expected = (days: number) => fmtDate(addDays(doneOn, days + GSC_LAG_DAYS))
  const lag = `Dữ liệu mới nhất hiện đến ${fmtDate(dataEnd)} (Search Console trễ khoảng ${GSC_LAG_DAYS} ngày).`
  return (
    <div className="rounded-lg border border-line p-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">Hiệu quả sau khi sửa</span>
        {m.kind === 'final' && <span className={`rounded px-2 py-0.5 text-[11px] font-semibold ${VERDICT_CLS[m.verdict]}`}>{VERDICT_LABEL[m.verdict]}</span>}
        {m.kind === 'interim' && (
          <>
            <span className="rounded bg-warn/15 px-2 py-0.5 text-[11px] font-semibold text-warn">Tạm thời</span>
            <span className={`rounded px-2 py-0.5 text-[11px] font-semibold ${VERDICT_CLS[m.verdict]}`}>{VERDICT_LABEL[m.verdict]}</span>
          </>
        )}
        {m.kind === 'insufficient' && <span className="rounded bg-line px-2 py-0.5 text-[11px] font-semibold text-muted">Chưa đủ dữ liệu</span>}
        {m.kind === 'pending' && <span className="rounded bg-line px-2 py-0.5 text-[11px] font-semibold text-muted">Đang đo</span>}
      </div>
      {m.kind === 'pending' && (
        <p className="mt-2 text-muted">
          Cần thêm {m.daysUntilInterim} ngày có dữ liệu sau ngày sửa ({fmtDate(doneOn)}). {lag} Dự kiến có số liệu tạm từ khoảng {expected(INTERIM_DAYS)}.
        </p>
      )}
      {m.kind === 'interim' && (
        <p className="mt-2 text-muted">
          Số liệu tạm trên {m.windowDays} ngày; cần thêm {m.daysUntilFinal} ngày có dữ liệu để có kết luận (28 ngày). {lag} Dự kiến có kết luận từ khoảng {expected(FINAL_DAYS)}.
        </p>
      )}
      {m.kind === 'final' && <p className="mt-2 text-muted">So {m.windowDays} ngày trước với {m.windowDays} ngày sau ngày sửa.</p>}
      {m.kind === 'insufficient' && <p className="mt-2 text-muted">{m.reason}.</p>}
      {m.kind !== 'pending' && m.kind !== 'insufficient' && <MetricsTable m={m.metrics} />}
      {m.kind === 'insufficient' && m.metrics && <MetricsTable m={m.metrics} />}
      <p className="mt-2 text-[11px] text-muted">{CAVEAT}{mock ? ' Dữ liệu đang xem là mô phỏng.' : ''}</p>
    </div>
  )
}
