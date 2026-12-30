'use client'
import Link from 'next/link'
import { useState } from 'react'
import { Panel } from '@/components/ui'
import { fmtDateTime, fmtNum, fmtPos } from '@/lib/format'
import { noIndexReason, pageHref, readablePath, type PageRow } from '@/lib/seo/by-page'
import type { FixWay } from '@/lib/seo/tracking'
import { BY_HAND, isByHand, WAY_CHIP, wayName } from './way-style'

type Row = Omit<PageRow, 'issues'> & { count: number }
const WAYS: FixWay[] = [1, 2, 3]
const NO_DATA = <span title="Chưa có dữ liệu" className="text-faint">–</span>
const num = (n: number | null, f: (n: number) => string) => (n === null ? NO_DATA : f(n))

/** Bảng "Từng trang" của một web (thay đổi 032): mỗi dòng một trang đã quét, bấm để xem mọi thứ của trang đó. */
export function PageTable({ site, rows, common, scanned, noAccess, times }: { site: string; rows: Row[]; common: { code: string; label: string; message: string }[]; scanned: number; noAccess: boolean; times: { queries: string | null; index: string | null } }) {
  const [q, setQ] = useState('')
  const needle = q.trim().toLowerCase()
  const shown = needle ? rows.filter(r => readablePath(r.path).toLowerCase().includes(needle) || r.title?.toLowerCase().includes(needle)) : rows
  return (
    <Panel>
      <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-2">
        <p className="min-w-0 flex-1 basis-64 text-xs text-muted">Đã quét {scanned} trang (tối đa 20 trang mỗi web){rows.length !== scanned && `, ${rows.length} trang khớp bộ lọc`}. Bấm vào một trang để xem thẻ SEO, các lỗi và cách sửa.</p>
        <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Tìm đường dẫn hoặc tiêu đề" aria-label="Tìm trang"
          className="w-full rounded-lg border border-line bg-bg px-3 py-1.5 text-xs outline-none focus:border-accent sm:w-64" />
      </div>
      <p className="border-b border-line px-4 py-2 text-xs text-muted">
        {noAccess ? 'Chưa có quyền Search Console cho web này nên chưa có số Google.' : 'Index, Click, Hiển thị, Vị trí lấy từ Search Console. Ba số sau tính 28 ngày, cộng từ các từ khóa Google cho xem (không gồm từ khóa ẩn danh). Dấu – là chưa có dữ liệu.'}
        {!noAccess && <span className="block">Từ khóa đồng bộ lúc: {times.queries ? fmtDateTime(times.queries) : 'chưa có dữ liệu'} · Hỏi index gần nhất: {times.index ? fmtDateTime(times.index) : 'chưa có dữ liệu'}</span>}
      </p>
      {common.length > 0 && (
        <details className="border-b border-line bg-line/20 px-4 py-2 text-xs">
          <summary className="cursor-pointer"><b>Lỗi chung của web ({common.length})</b> <span className="text-muted">· robots.txt, chứng chỉ, chuyển hướng, tranh từ khóa: không thuộc riêng trang nào</span></summary>
          <ul className="mt-1 space-y-0.5">{common.map((i, n) => (
            <li key={n}><Link href={`/audit/${site}/${i.code}`} className="font-medium hover:text-accent">{i.label}</Link> <span className="text-muted">· {i.message}</span></li>
          ))}</ul>
        </details>
      )}
      {shown.length === 0 ? <p className="p-8 text-center text-sm text-muted">{needle ? 'Không có trang nào khớp.' : 'Không có trang nào có lỗi ở bộ lọc này.'}</p> : (
        <div className="overflow-x-auto">
          {/* Độ rộng cột cố định để tiêu đề dài không đẩy bảng tràn ngang; cột Trang nhận phần còn lại.
              Dưới xl bảng phải cuộn, nên nút "Xem trang" chuyển vào cột Trang để khỏi bị khuất. */}
          <table className="w-full min-w-[824px] table-fixed text-[13px] xl:min-w-[920px]">
            <thead>
              <tr className="border-b border-line text-left">
                <th className="px-4">Trang</th><th className="w-14 px-2 text-right">High</th><th className="w-20 px-2 text-right">Medium</th>
                <th className="w-28 px-2">Cần ai làm</th><th className="w-20 px-2">Đã sửa</th>
                <th className="w-24 px-2">Index</th><th className="w-16 px-2 text-right">Click</th><th className="w-20 px-2 text-right">Hiển thị</th><th className="w-16 px-2 text-right">Vị trí</th>
                <th className="hidden w-24 px-2 xl:table-cell"><span className="sr-only">Mở trang</span></th>
              </tr>
            </thead>
            <tbody>
              {shown.map(r => (
                <tr key={r.path} className="border-b border-line/60 last:border-0 hover:bg-line/30">
                  <td className="px-4">
                    <Link href={pageHref(site, r.path)} className="break-all font-medium hover:text-accent">{readablePath(r.path)}</Link>
                    <div title={r.title ?? undefined} className="truncate text-[11px] text-muted">{r.title ?? '(chưa có tiêu đề)'}</div>
                    <Link href={pageHref(site, r.path)} aria-label={`Xem trang ${readablePath(r.path)}`} className="text-xs text-accent hover:underline xl:hidden">Xem trang ›</Link>
                  </td>
                  <td className={`px-2 text-right font-semibold ${r.high ? 'text-bad' : 'text-faint'}`}>{r.high}</td>
                  <td className={`px-2 text-right ${r.medium ? 'text-warn' : 'text-faint'}`}>{r.medium}</td>
                  <td className="px-2">
                    {r.count === 0 ? <span className="text-xs text-ok">Không có lỗi</span> : (
                      <div className="flex flex-wrap gap-1">{WAYS.filter(w => r.ways[w] > 0).map(w => (
                        <span key={w} title={wayName(site, w)} className={`tabular whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-semibold ${WAY_CHIP[w]}`}>Cách {w}: {r.ways[w]}</span>
                      ))}
                        {WAYS.some(w => r.ways[w] > 0 && isByHand(site, w)) && (
                          <span className="basis-full text-[11px] text-warn">Cách {WAYS.filter(w => r.ways[w] > 0 && isByHand(site, w)).join(', ')}: {BY_HAND}</span>
                        )}
                      </div>
                    )}
                  </td>
                  <td className="tabular whitespace-nowrap px-2 text-xs text-muted">{r.fixed + r.open > 0 ? `${r.fixed}/${r.fixed + r.open}` : '–'}</td>
                  {noAccess ? <td colSpan={4} className="px-2 text-[11px] text-faint">Chưa có quyền Search Console</td> : (
                    <>
                      <td className="px-2 text-xs">
                        {r.google.index === null ? <span title={noIndexReason(site, r.ok).hint} className="whitespace-nowrap text-faint">{noIndexReason(site, r.ok).label}</span> : (
                          <span title={r.google.index.reason ?? undefined} className={`whitespace-nowrap font-semibold ${r.google.index.indexed ? 'text-ok' : 'text-warn'}`}>{r.google.index.indexed ? 'Đã index' : 'Chưa index'}</span>
                        )}
                      </td>
                      <td className="tabular whitespace-nowrap px-2 text-right">{num(r.google.clicks, fmtNum)}</td>
                      <td className="tabular whitespace-nowrap px-2 text-right">{num(r.google.impressions, fmtNum)}</td>
                      <td className="tabular whitespace-nowrap px-2 text-right">{num(r.google.position, fmtPos)}</td>
                    </>
                  )}
                  <td className="hidden px-2 text-end xl:table-cell"><Link href={pageHref(site, r.path)} className="whitespace-nowrap text-xs text-accent hover:underline">Xem trang ›</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  )
}
