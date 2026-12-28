'use client'
import Link from 'next/link'
import { useState } from 'react'
import { Panel } from '@/components/ui'
import { pageHref, readablePath, type PageRow } from '@/lib/seo/by-page'
import { FIX_WAY_SHORT, type FixWay } from '@/lib/seo/tracking'
import { WAY_CHIP } from './way-style'

type Row = Omit<PageRow, 'issues'> & { count: number }
const WAYS: FixWay[] = [1, 2, 3]

/** Bảng "Từng trang" của một web (thay đổi 032): mỗi dòng một trang đã quét, bấm để xem mọi thứ của trang đó. */
export function PageTable({ site, rows, common, scanned }: { site: string; rows: Row[]; common: { code: string; label: string; message: string }[]; scanned: number }) {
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
      {common.length > 0 && (
        <details className="border-b border-line bg-line/20 px-4 py-2 text-xs">
          <summary className="cursor-pointer"><b>Lỗi chung của web ({common.length})</b> <span className="text-muted">· robots.txt, chứng chỉ, chuyển hướng: không thuộc trang nào</span></summary>
          <ul className="mt-1 space-y-0.5">{common.map((i, n) => (
            <li key={n}><Link href={`/audit/${site}/${i.code}`} className="font-medium hover:text-accent">{i.label}</Link> <span className="text-muted">· {i.message}</span></li>
          ))}</ul>
        </details>
      )}
      {shown.length === 0 ? <p className="p-8 text-center text-sm text-muted">{needle ? 'Không có trang nào khớp.' : 'Không có trang nào có lỗi ở bộ lọc này.'}</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-line text-left">
                <th className="px-4">Trang</th><th className="px-3 text-right">High</th><th className="px-3 text-right">Medium</th>
                <th className="px-3">Cần ai làm</th><th className="px-3">Đã sửa</th><th className="px-4" />
              </tr>
            </thead>
            <tbody>
              {shown.map(r => (
                <tr key={r.path} className="border-b border-line/60 last:border-0 hover:bg-line/30">
                  <td className="max-w-md px-4">
                    <Link href={pageHref(site, r.path)} className="break-all font-medium hover:text-accent">{readablePath(r.path)}</Link>
                    <div className="truncate text-[11px] text-muted">{r.title ?? '(chưa có tiêu đề)'}</div>
                  </td>
                  <td className={`px-3 text-right font-semibold ${r.high ? 'text-bad' : 'text-faint'}`}>{r.high}</td>
                  <td className={`px-3 text-right ${r.medium ? 'text-warn' : 'text-faint'}`}>{r.medium}</td>
                  <td className="px-3">
                    {r.count === 0 ? <span className="text-xs text-ok">Không có lỗi</span> : (
                      <div className="flex flex-wrap gap-1">{WAYS.filter(w => r.ways[w] > 0).map(w => (
                        <span key={w} title={FIX_WAY_SHORT[w]} className={`tabular whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-semibold ${WAY_CHIP[w]}`}>Cách {w}: {r.ways[w]}</span>
                      ))}</div>
                    )}
                  </td>
                  <td className="tabular whitespace-nowrap px-3 text-xs text-muted">{r.fixed + r.open > 0 ? `${r.fixed}/${r.fixed + r.open}` : '–'}</td>
                  <td className="px-4 text-end"><Link href={pageHref(site, r.path)} className="whitespace-nowrap text-xs text-accent hover:underline">Xem trang ›</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  )
}
