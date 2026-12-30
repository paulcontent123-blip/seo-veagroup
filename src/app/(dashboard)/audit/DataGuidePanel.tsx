// Khối "Kết nối số liệu Google" ở trang audit một web (W-25): chỉ hiện khi web đang thiếu số.
// Chỉ đọc số đã đồng bộ, không gọi Google khi mở trang.
import { Panel } from '@/components/ui'
import { dataGuides, pickDataGuides } from '@/lib/audit/data-guide'
import { loadServiceAccount } from '@/lib/google/store'
import { parsePeriod } from '@/lib/period'
import { getRepo } from '@/lib/repo'
import { createAdminClient } from '@/lib/supabase/admin'
import { connectionOf, loadDomainRows } from '@/lib/views'

const TITLE = 'Kết nối số liệu Google'
const SUB = 'Cách 3: người làm, hệ thống không tự sửa'

export async function DataGuidePanel({ site, noAccess, isAdmin }: { site: string; noAccess: boolean; isAdmin: boolean }) {
  // Cùng khoảng 28 ngày và cùng cách xét với trang Audit (loadAuditItems).
  const rows = await getRepo()
    .then(repo => loadDomainRows(repo, parsePeriod({}, repo.dataEnd()), undefined, site))
    .catch(() => null)
  if (!rows) return (
    <Panel title={TITLE}>
      <p className="px-4 py-3 text-xs text-bad">Không đọc được tình trạng số liệu. Tải lại trang để thử lại.</p>
    </Panel>
  )
  const row = rows.find(r => r.domain.hostname === site)
  const keys = row ? pickDataGuides(connectionOf(row), noAccess) : []
  if (!keys.length) return null
  // Email service account chỉ đọc cho Admin, như trang Settings; khóa không rời máy chủ.
  const serviceEmail = isAdmin ? await loadServiceAccount(createAdminClient()).then(a => a?.client_email ?? null).catch(() => null) : null

  return (
    <Panel title={TITLE} sub={SUB}>
      <ul>{dataGuides(keys, { site, isAdmin, serviceEmail }).map(g => (
        <li key={g.key} className="border-b border-line/60 text-xs last:border-0">
          <details className="group">
            <summary className="flex cursor-pointer list-none flex-wrap items-baseline gap-x-2 px-4 py-2 hover:bg-line/30">
              <span className="text-muted group-open:hidden">▸</span><span className="hidden text-muted group-open:inline">▾</span>
              <span className="font-semibold">{g.title}</span>
              <span className="text-muted group-open:hidden">Xem cách làm</span>
            </summary>
            <dl className="space-y-1.5 break-words px-4 pb-3 pt-1">
              <div><dt className="font-semibold">Chuyện gì</dt><dd className="text-muted">{g.what}</dd></div>
              <div><dt className="font-semibold">Ảnh hưởng</dt><dd className="text-muted">{g.impact}</dd></div>
              <div><dt className="font-semibold">Ai làm</dt><dd className="text-muted">{g.who}</dd></div>
              <div>
                <dt className="font-semibold">Các bước</dt>
                <dd className="text-muted"><ol className="list-decimal space-y-0.5 pl-5">{g.steps.map(s => <li key={s}>{s}</li>)}</ol></dd>
              </div>
              <div><dt className="font-semibold">Kiểm đã xong</dt><dd className="text-muted">{g.check}</dd></div>
            </dl>
          </details>
        </li>
      ))}</ul>
    </Panel>
  )
}
