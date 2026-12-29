'use client'
// Phần phụ thuộc bộ lọc của trang audit một web (thay đổi 032, mục 4.8). Bộ lọc nằm trên địa chỉ: đổi bằng
// history.pushState và đọc lại bằng useSearchParams, nên không gọi máy chủ. Số liệu tính lại từ props, không giữ bản sao.
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import type { ComponentProps, ReactNode } from 'react'
import { Panel } from '@/components/ui'
import { ISSUE_LABEL, type IssueSeverity } from '@/lib/seo/rules'
import { parseView, siteView, viewHref, type ViewData } from '@/lib/seo/site-view'
import { fixWayOf, type FixWay } from '@/lib/seo/tracking'
import { PageTable } from './PageTable'
import { BY_HAND, isByHand, WAY_BAR, WAY_CHIP, wayHelp, wayName } from './way-style'

const SEV: Record<IssueSeverity, { label: string; cls: string }> = {
  high: { label: 'High', cls: 'bg-bad/15 text-bad' },
  medium: { label: 'Medium', cls: 'bg-warn/15 text-warn' },
  low: { label: 'Medium', cls: 'bg-warn/15 text-warn' },   // chỉ còn 2 mức: mức thấp gộp vào Medium
}
const DONE_BY: Record<FixWay, string> = { 1: 'hệ thống làm', 2: 'hệ thống + người', 3: 'người làm' }

const useView = () => parseView(useSearchParams())

/** Liên kết đổi bộ lọc tại chỗ. Vẫn là thẻ a: dùng được bàn phím, Ctrl+bấm mở tab mới. */
function FilterLink({ href, ...rest }: ComponentProps<'a'> & { href: string }) {
  return (
    <a {...rest} href={href} onClick={e => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      e.preventDefault()
      // Bấm lại mục đang chọn thì không thêm một bước vào lịch sử trình duyệt.
      if (href !== window.location.pathname + window.location.search) window.history.pushState(null, '', href)
    }} />
  )
}

/** Khối chỉ hiện khi đang lọc "Sửa được". */
export function OnlyFix({ children }: { children: ReactNode }) {
  return useView().sev === 'fix' ? children : null
}

export interface WayCard { way: FixWay; fixed: number; open: number; total: number; names: string[] }

/** Ba thẻ Cách 1, 2, 3 của khối "Tiến độ sửa lỗi", bấm để lọc. */
export function WayCards({ site, cards, canFix }: { site: string; cards: WayCard[]; canFix: boolean }) {
  const view = useView()
  return (
    <div>
      <div className="mb-1 text-muted">Bấm một cách để chỉ xem các lỗi của cách đó trong danh sách bên dưới.</div>
      <div className="grid items-stretch gap-2 sm:grid-cols-3">
        {cards.map(({ way: w, fixed, open, total, names }) => {
          const on = view.way === w
          return (
            <FilterLink key={w} href={viewHref(site, view, { way: on ? null : w })} aria-current={on ? 'true' : undefined}
              className={`block rounded-lg border border-l-4 px-3 py-2 ${WAY_BAR[w]} ${on ? 'border-y-accent border-r-accent bg-accent/10' : 'border-y-line border-r-line hover:bg-line/30'}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="font-semibold"><span className={`mr-1.5 rounded px-1.5 py-0.5 text-[11px] ${WAY_CHIP[w]}`}>Cách {w}</span>{wayName(site, w)}</div>
                <span className={`tabular rounded-full px-2 py-0.5 text-[11px] font-semibold ${open > 0 ? 'bg-warn/15 text-warn' : 'bg-ok/15 text-ok'}`}>{open > 0 ? `${open} còn mở` : 'xong'}</span>
              </div>
              <div className="tabular text-muted">{fixed} đã sửa · {open} còn mở · {isByHand(site, w) ? BY_HAND : DONE_BY[w]}</div>
              {names.length > 0 && <div className="mt-1">Còn mở: {names.slice(0, 3).join(', ')}{names.length > 3 ? ` và ${names.length - 3} loại khác` : ''}</div>}
              {names.length === 0 && total > 0 && <div className="mt-1 text-ok">Không còn lỗi mở ở cách này.</div>}
              {total === 0 && <div className="mt-1 text-muted">Chưa có lỗi nào thuộc cách này.</div>}
              {w !== 3 && !canFix && open > 0 && <div className="mt-1 text-warn">Web chưa cài gói nhận sửa đổi nên hiện phải làm tay.</div>}
            </FilterLink>
          )
        })}
      </div>
    </div>
  )
}

type TableProps = ComponentProps<typeof PageTable>

/** Dòng "Đang xem Cách …", hàng nút cách xem và bộ lọc, bảng theo loại lỗi hoặc từng trang. */
export function SiteViews({ site, data, noAccess, times }: { site: string; data: ViewData; noAccess: boolean; times: TableProps['times'] }) {
  const view = useView()
  const { sev, way, byPage } = view
  const v = siteView(data, view)
  const href = (change: Parameters<typeof viewHref>[2]) => viewHref(site, view, change)

  return (
    <>
      {way && (
        <p className="rounded-lg border border-accent/30 bg-accent/10 px-4 py-2 text-xs text-accent">
          Đang xem <b>Cách {way}: {wayName(site, way)}</b> ({v.wayCount[way]} lỗi). {wayHelp(site, way)} <FilterLink href={href({ way: null })} className="font-semibold underline">Bỏ lọc</FilterLink>
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <div className="mr-2 inline-flex rounded-lg border border-line bg-bg p-0.5">
          {([[false, 'Theo loại lỗi'], [true, 'Từng trang']] as const).map(([p, l]) => (
            <FilterLink key={l} href={href({ byPage: p })} aria-current={byPage === p ? 'true' : undefined}
              className={`rounded-md px-3 py-1 font-semibold ${byPage === p ? 'bg-accent text-white' : 'text-muted hover:bg-line/60'}`}>{l}</FilterLink>
          ))}
        </div>
        {([['', `Tất cả (${v.total})`], ...(v.fixCount || sev === 'fix' ? [['fix', `Sửa được (${v.fixCount})`]] as const : []), ['high', `High (${v.high})`], ['medium', `Medium (${v.medium})`]] as const).map(([s, l]) => (
          <FilterLink key={s} href={href({ sev: s })}
            className={`rounded-lg border px-3 py-1.5 ${sev === s ? 'border-accent bg-accent/15 font-semibold text-accent' : 'border-line text-muted hover:text-fg'}`}>{l}</FilterLink>
        ))}
      </div>

      {byPage && data.scanned > 0 ? <PageTable site={site} rows={v.pageRows} common={v.common} scanned={data.scanned} noAccess={noAccess} times={times} /> : <Panel>
        {v.listCount === 0 ? (
          <p className="p-8 text-center text-sm text-muted">{data.scanned ? 'Không có lỗi ở mức này.' : 'Chưa có dữ liệu. Bấm Quét.'}</p>
        ) : (
          <div>
            <p className="border-b border-line px-4 py-2 text-xs text-muted">{v.groups.length} loại lỗi, {v.listCount} lỗi. Bấm vào một loại lỗi để xem giải thích, các bước sửa và danh sách trang.</p>
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="border-b border-line text-left text-[11px] uppercase tracking-wide text-muted">
                    <th className="px-4 py-2">Mức</th><th className="px-3 py-2">Loại lỗi</th>
                    <th className="px-3 py-2 text-right">Số lỗi</th><th className="px-3 py-2">Cách sửa</th>
                    <th className="px-3 py-2">Đã sửa</th><th className="px-4 py-2" />
                  </tr>
                </thead>
                <tbody className="tabular">
                  {v.groups.map(g => {
                    const w = fixWayOf(g.code)
                    const pr = data.progress[g.code]
                    const total = pr ? pr.fixed + pr.open : 0
                    const to = `/audit/${site}/${g.code}`
                    return (
                      <tr key={g.code} className="border-b border-line/60 last:border-0 hover:bg-line/30">
                        <td className="px-4 py-2.5"><span className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${SEV[g.severity].cls}`}>{SEV[g.severity].label}</span></td>
                        <td className="px-3 py-2.5"><Link href={to} className="font-medium hover:text-accent">{ISSUE_LABEL[g.code]}</Link></td>
                        <td className="px-3 py-2.5 text-right">{g.count}</td>
                        <td className="px-3 py-2.5"><span title={wayHelp(site, w)} className={`whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-semibold ${WAY_CHIP[w]}`}>Cách {w} · {wayName(site, w)}</span></td>
                        <td className="px-3 py-2.5">
                          {pr ? (
                            <div className="flex items-center gap-2 text-xs">
                              <div className="h-1.5 w-16 overflow-hidden rounded-full bg-line"><div className="h-full bg-ok" style={{ width: `${total ? Math.round((pr.fixed / total) * 100) : 0}%` }} /></div>
                              <span className="whitespace-nowrap text-muted">{pr.fixed}/{total}</span>
                            </div>
                          ) : <span className="text-xs text-muted">–</span>}
                        </td>
                        <td className="px-4 py-2.5 text-end"><Link href={to} className="whitespace-nowrap text-xs text-accent hover:underline">Chi tiết ›</Link></td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Panel>}
    </>
  )
}
