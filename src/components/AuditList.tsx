// Danh sách lỗi đã khử trùng: dùng ở trang Audit, chi tiết domain và Overview.
import Link from 'next/link'
import type { AuditItem, AuditKind, Level } from '@/lib/audit/issues'
import { fmtDate, fmtDateTime } from '@/lib/format'
import { ISSUE_LABEL } from '@/lib/seo/rules'

export const KIND_LABEL: Record<AuditKind, string> = { data: 'Đọc dữ liệu', seo: 'SEO Audit' }
const LEVEL: Record<Level, { label: string; cls: string }> = {
  high: { label: 'High', cls: 'bg-bad/15 text-bad' },
  medium: { label: 'Medium', cls: 'bg-warn/15 text-warn' },
}
export const LevelBadge = ({ level }: { level: Level }) => (
  <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${LEVEL[level].cls}`}>{LEVEL[level].label}</span>
)
const Tag = ({ children, cls = 'bg-line text-muted' }: { children: React.ReactNode; cls?: string }) => (
  <span className={`rounded px-1.5 py-0.5 text-[10px] ${cls}`}>{children}</span>
)
/** Lỗi quét có trang chi tiết riêng (giải thích, các bước sửa, danh sách trang); lỗi khác về trang audit của web. */
const detailHref = (i: AuditItem) => {
  const code = i.topic.startsWith('scan:') ? i.topic.slice(5) : ''
  return Object.hasOwn(ISSUE_LABEL, code) ? `/audit/${i.hostname}/${code}` : `/audit/${i.hostname}`
}
const when = (s: string) => (s.length === 10 ? `số liệu đến ${fmtDate(s)}` : fmtDateTime(s))

const FixTags = ({ i }: { i: AuditItem }) => (
  <>
    {i.fixMode && <Tag cls="bg-accent/10 text-accent">{i.fixMode === 'click' ? 'Bấm Sửa' : 'Nhập nội dung rồi Áp dụng'}</Tag>}
    {i.beforeOutage && <Tag>Quét trước khi sập</Tag>}
  </>
)
const BUTTON = 'whitespace-nowrap rounded-lg border border-line px-2.5 py-1 text-xs text-muted hover:text-accent'
const DetailLink = ({ i }: { i: AuditItem }) => <Link href={detailHref(i)} className={BUTTON}>{i.fixMode ? 'Sửa lỗi này ›' : 'Xem chi tiết ›'}</Link>

/** Lỗi quét gọn một dòng cho chế độ gộp theo web: phần giải thích đã có ở trang chi tiết. */
function CompactRow({ i }: { i: AuditItem }) {
  return (
    <li className="flex flex-wrap items-center gap-3 border-b border-line/60 px-4 py-2 last:border-0">
      <LevelBadge level={i.level} />
      <div className="flex min-w-0 flex-1 basis-48 flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        <b>{i.title}</b>
        <span className="tabular whitespace-nowrap text-xs text-muted">{i.pages === null ? 'cả web' : `${i.pages} trang`}</span>
        <FixTags i={i} />
      </div>
      <div className="ml-auto"><DetailLink i={i} /></div>
    </li>
  )
}

/** `names`: tên hiển thị theo hostname; bỏ trống khi danh sách chỉ của một web. */
function Row({ i, names }: { i: AuditItem; names?: Map<string, string> }) {
  return (
    <li className="flex flex-wrap items-start gap-3 border-b border-line/60 px-4 py-3 last:border-0">
      <LevelBadge level={i.level} />
      <div className="min-w-0 flex-1 basis-64">
        <div className="flex flex-wrap items-center gap-1.5 text-sm">
          <b>{i.title}</b>
          {names && <Link href={`/domains/${i.hostname}`} className="text-xs text-muted hover:text-accent">{names.get(i.hostname) ?? i.hostname}</Link>}
          <Tag>{KIND_LABEL[i.kind]}</Tag>
          <FixTags i={i} />
        </div>
        <p className="text-xs text-muted">{i.detail}</p>
        {i.fix && <p className="mt-0.5 text-xs">Cách xử lý: <span className="text-muted">{i.fix}</span></p>}
        {i.evidence.length > 0 && (
          <details className="mt-0.5 text-xs">
            <summary className="cursor-pointer text-faint hover:text-accent">{i.kind === 'seo' ? 'Trang bị ảnh hưởng' : 'Bằng chứng thêm'} ({i.evidence.length})</summary>
            <ul className="ml-4 list-disc break-all text-muted">{i.evidence.map((e, n) => <li key={n}>{e}</li>)}</ul>
          </details>
        )}
      </div>
      <div className="flex flex-col items-end gap-1 text-[11px] text-faint">
        {i.asOf && <span>{i.fromAlert && 'Phát hiện '}{when(i.asOf)}</span>}
        {i.kind === 'seo' && <DetailLink i={i} />}
        {i.kind === 'data' && <Link href={`/domains/${i.hostname}`} className={BUTTON}>Xem số liệu ›</Link>}
      </div>
    </li>
  )
}

/** `compact`: lỗi quét chỉ còn một dòng; mục đọc dữ liệu vẫn đầy đủ. */
export function AuditList({ items, names, empty = 'Không có lỗi nào.', compact = false }: { items: AuditItem[]; names?: Map<string, string>; empty?: string; compact?: boolean }) {
  if (!items.length) return <p className="p-8 text-center text-sm text-muted">{empty}</p>
  // Lỗi quét của web đang sập được thu gọn: việc trước mắt là cho web chạy lại.
  const now = items.filter(i => !i.beforeOutage), before = items.filter(i => i.beforeOutage)
  const key = (i: AuditItem) => `${i.hostname}|${i.topic}`
  const row = (i: AuditItem) => (compact && i.kind === 'seo' ? <CompactRow key={key(i)} i={i} /> : <Row key={key(i)} i={i} names={names} />)
  return (
    <>
      <ul>{now.map(row)}</ul>
      {before.length > 0 && (
        <details className="border-t border-line">
          <summary className="cursor-pointer px-4 py-3 text-xs text-muted hover:text-accent">{before.length} lỗi quét từ trước khi web sập</summary>
          <ul>{before.map(row)}</ul>
        </details>
      )}
    </>
  )
}
