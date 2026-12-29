// Trang Audit: mỗi web một dòng tóm tắt, bấm mới mở lỗi của web đó.
import Link from 'next/link'
import { AuditList } from '@/components/AuditList'
import { countAudit, type AuditItem } from '@/lib/audit/issues'
import { fmtDateTime } from '@/lib/format'

/** Nhiều High đứng trước, rồi nhiều Medium, rồi theo tên. */
export function groupBySite(items: AuditItem[], names: Map<string, string>) {
  const bySite = new Map<string, AuditItem[]>()
  for (const i of items) bySite.set(i.hostname, [...(bySite.get(i.hostname) ?? []), i])
  return [...bySite]
    .map(([hostname, list]) => ({ hostname, name: names.get(hostname) ?? hostname, items: list, count: countAudit(list) }))
    .sort((a, b) => b.count.high - a.count.high || b.count.medium - a.count.medium || a.name.localeCompare(b.name, 'vi'))
}

export function AuditBySite({ items, names }: { items: AuditItem[]; names: Map<string, string> }) {
  if (!items.length) return <p className="p-8 text-center text-sm text-muted">Không có lỗi nào khớp bộ lọc.</p>
  return (
    <ul>
      {groupBySite(items, names).map(g => {
        // Mọi lỗi quét của một web cùng một lần quét, nên giờ quét chỉ ghi một lần ở đây.
        const scannedAt = g.items.find(i => i.kind === 'seo')?.asOf
        return (
        <li key={g.hostname} className="border-b border-line last:border-0">
          <details className="group">
            <summary className="flex cursor-pointer list-none flex-wrap items-center gap-3 px-4 py-3 hover:bg-line/30 [&::-webkit-details-marker]:hidden">
              <span aria-hidden className="w-3 text-[10px] text-faint transition-transform group-open:rotate-90">▶</span>
              <span className="min-w-0 flex-1 basis-48">
                <b className="text-sm">{g.name}</b>
                <span className="ml-2 text-xs text-faint">{g.hostname}</span>
                {scannedAt && <span className="ml-2 inline-block text-xs text-faint">quét lúc {fmtDateTime(scannedAt)}</span>}
              </span>
              <span className={`tabular whitespace-nowrap text-xs font-semibold sm:w-24 sm:text-right ${g.count.high ? 'text-bad' : 'text-faint'}`}>{g.count.high} loại High</span>
              <span className={`tabular whitespace-nowrap text-xs font-semibold sm:w-28 sm:text-right ${g.count.medium ? 'text-warn' : 'text-faint'}`}>{g.count.medium} loại Medium</span>
              {g.items.some(i => i.kind === 'seo') && (
                <Link href={`/audit/${g.hostname}`} className="whitespace-nowrap rounded-lg border border-line px-2.5 py-1 text-xs font-medium text-accent hover:bg-line/40">Xem audit của web ›</Link>
              )}
            </summary>
            <div className="border-t border-line/60 bg-bg2/40 pl-4">
              <AuditList items={g.items} compact />
              <p className="px-4 pb-3 text-xs">{g.items.some(i => i.kind === 'seo') && <><Link href={`/audit/${g.hostname}`} className="text-accent hover:underline">Xem toàn bộ audit của {g.name} →</Link> · </>}<Link href={`/domains/${g.hostname}`} className="text-accent hover:underline">Mở trang của {g.name} →</Link></p>
            </div>
          </details>
        </li>
        )
      })}
    </ul>
  )
}
