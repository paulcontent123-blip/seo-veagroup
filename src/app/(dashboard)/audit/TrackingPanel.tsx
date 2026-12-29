import Link from 'next/link'
import { Panel } from '@/components/ui'
import { fmtDateTime } from '@/lib/format'
import { pageHref, readablePath } from '@/lib/seo/by-page'
import { ISSUE_LABEL, SITE_CODES, type IssueCode } from '@/lib/seo/rules'
import { WayCards } from './SiteViews'
import { fixWayOf, googleReread, percentFixed, summarize, type FixWay, type TrackRow } from '@/lib/seo/tracking'

const SHOWN = 15
const WAYS: FixWay[] = [1, 2, 3]
const label = (code: string) => ISSUE_LABEL[code as IssueCode] ?? code

/** Đường dẫn của lỗi, bấm sang trang chi tiết của trang đó; lỗi chung của web thì chỉ là chữ. */
const PathLink = ({ site, r }: { site: string; r: TrackRow }) => (SITE_CODES.has(r.code as IssueCode)
  ? <span>{r.path}</span>
  : <Link href={pageHref(site, r.path)} className="break-all hover:text-accent hover:underline">{readablePath(r.path)}</Link>)

/** Google đã đọc lại trang sau khi sửa chưa (thay đổi 032). Lỗi chung của web không thuộc trang nào nên không ghi. */
export function GoogleReread({ row, crawled }: { row: TrackRow; crawled: Map<string, string | null> }) {
  const state = googleReread(row, crawled.get(row.url))
  if (!state) return null
  if (!crawled.has(row.url)) return <span className="text-faint">· Google: chưa có dữ liệu</span>
  return state.readAt
    ? <span className="text-ok">· Google đã đọc lại ngày {fmtDateTime(state.readAt)}</span>
    : <span className="text-warn">· Chờ Google đọc lại</span>
}

/** Tên các loại lỗi còn mở, loại nhiều nhất trước. */
function openNames(rows: TrackRow[]): string[] {
  const n = new Map<string, number>()
  for (const r of rows) if (r.status !== 'fixed') n.set(r.code, (n.get(r.code) ?? 0) + 1)
  return [...n].sort((a, b) => b[1] - a[1]).map(([code, c]) => `${label(code)}${c > 1 ? ` (${c})` : ''}`)
}

/**
 * Khối "Tiến độ sửa lỗi" của một web (thay đổi 027). `rows` null = chưa áp migration.
 * Ba thẻ Cách 1, 2, 3 là bộ lọc: bấm vào thì danh sách lỗi bên dưới chỉ còn lỗi của cách đó. Việc lọc chạy trên trình duyệt.
 */
export function TrackingPanel({ site, rows, canFix, crawled }: { site: string; crawled: Map<string, string | null>; rows: TrackRow[] | null; canFix: boolean }) {
  if (rows === null) {
    return <p className="rounded-lg border border-line bg-card px-4 py-2 text-xs text-muted">Theo dõi tiến độ sửa lỗi chưa bật (chưa áp migration seo_issue_tracking).</p>
  }
  if (rows.length === 0) {
    return <p className="rounded-lg border border-line bg-card px-4 py-2 text-xs text-muted">Chưa có dữ liệu tiến độ: bản quét kế tiếp sẽ ghi các lỗi hiện có làm mốc đầu, từ lần quét sau mới biết lỗi nào đã sửa.</p>
  }
  const all = summarize(rows)
  const pct = percentFixed(all.fixed, all.open)
  const hpct = percentFixed(all.highFixed, all.highOpen)
  const fixed = rows.filter(r => r.status === 'fixed').sort((a, b) => (b.fixedAt ?? '').localeCompare(a.fixedAt ?? ''))
  const reopened = rows.filter(r => r.status === 'reopened')
  const waiting = rows.filter(r => r.status !== 'fixed' && r.unseenScans > 0)
  // Lỗi cách 2 và 3 còn mở là việc đang chờ người: hệ thống không tự làm được nốt. Web chưa cài gói thì mọi lỗi còn mở đều chờ người.
  const waitingPeople = rows.filter(r => r.status !== 'fixed' && (!canFix || fixWayOf(r.code) !== 1)).length

  return (
    <Panel title="Tiến độ sửa lỗi" sub="Đã sửa / (đã sửa + còn mở), tính từ lần quét đầu tiên được theo dõi. Lỗi quay lại tính là còn mở.">
      <div className="space-y-4 px-4 py-3 text-xs">
        <div className="flex flex-wrap items-end gap-x-8 gap-y-2">
          <div>
            <div className="tabular text-2xl font-bold">{all.fixed}<span className="text-muted"> / {all.fixed + all.open}</span>{pct !== null && <span className="ml-2 text-base text-ok">{pct}%</span>}</div>
            <div className="text-muted">lỗi đã sửa</div>
          </div>
          <div className="tabular">
            <div className="text-sm font-semibold">{all.highFixed} / {all.highFixed + all.highOpen}{hpct !== null && <span className="ml-1 text-ok">{hpct}%</span>}</div>
            <div className="text-muted">riêng mức High</div>
          </div>
          <div className="tabular">
            <div className={`text-sm font-semibold ${waitingPeople > 0 ? 'text-warn' : 'text-ok'}`}>{waitingPeople}</div>
            <div className="text-muted">lỗi đang chờ người làm</div>
          </div>
          {all.reopened > 0 && <div className="tabular"><div className="text-sm font-semibold text-bad">{all.reopened}</div><div className="text-muted">lỗi quay lại</div></div>}
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-line"><div className="h-full bg-ok" style={{ width: `${pct ?? 0}%` }} /></div>

        <WayCards site={site} canFix={canFix} cards={WAYS.map(way => {
          const mine = rows.filter(r => fixWayOf(r.code) === way)
          const { fixed, open } = summarize(mine)
          return { way, fixed, open, total: mine.length, names: openNames(mine) }
        })} />

        {reopened.length > 0 && (
          <div>
            <div className="mb-1 font-semibold text-bad">Lỗi quay lại sau khi đã sửa</div>
            <ul className="space-y-0.5">{reopened.slice(0, SHOWN).map(r => (
              <li key={`${r.code}|${r.url}`}><span className="font-medium">{label(r.code)}</span> <span className="text-muted"><PathLink site={site} r={r} /> · quay lại {r.reopenedAt ? fmtDateTime(r.reopenedAt) : ''} ({r.reopenCount} lần)</span></li>
            ))}</ul>
          </div>
        )}

        {fixed.length > 0 && (
          <details>
            <summary className="cursor-pointer font-semibold">Đã sửa gần đây ({fixed.length}) <span className="font-normal text-muted">· {fixed.filter(r => r.fixedVia === 'dashboard').length} bằng dashboard, {fixed.filter(r => r.fixedVia !== 'dashboard').length} ngoài dashboard</span></summary>
            <ul className="mt-1 space-y-0.5">{fixed.slice(0, SHOWN).map(r => (
              <li key={`${r.code}|${r.url}`}>
                <span className="font-medium">{label(r.code)}</span> <span className="text-muted"><PathLink site={site} r={r} /> · {r.fixedAt ? fmtDateTime(r.fixedAt) : ''}</span>{' '}
                <span className={`rounded px-1.5 py-0.5 ${r.fixedVia === 'dashboard' ? 'bg-accent/10 text-accent' : 'bg-line text-muted'}`}>{r.fixedVia === 'dashboard' ? 'sửa bằng dashboard' : 'sửa ngoài dashboard'}</span>{' '}
                <GoogleReread row={r} crawled={crawled} />
              </li>
            ))}</ul>
            {fixed.length > SHOWN && <p className="mt-1 text-muted">Đang hiện {SHOWN}/{fixed.length} lỗi đã sửa.</p>}
          </details>
        )}

        {waiting.length > 0 && (
          <p className="text-muted">{waiting.length} lỗi chưa được xác nhận vì lần quét gần đây không đọc lại trang của chúng (quét chỉ lấy tối đa 20 trang), nên chưa tính là đã sửa.</p>
        )}
        <p className="text-muted">“Đã sửa” nghĩa là quét lại không còn thấy lỗi. “Google đã đọc lại” dựa trên lần hỏi Google gần nhất, mỗi trang đã quét được hỏi lại khoảng 7 ngày một lần.</p>
      </div>
    </Panel>
  )
}
