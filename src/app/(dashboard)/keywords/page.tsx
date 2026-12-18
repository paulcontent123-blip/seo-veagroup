// Bố cục theo demo gốc: gợi ý SEO, uptime, phân tích từ khóa theo domain, Keyword Research.
import Link from 'next/link'
import { Panel } from '@/components/ui'
import { TASKS_ENABLED } from '@/lib/features'
import { fmtNum } from '@/lib/format'
import { barsFromHours, FAST_MS, MIN_IMPRESSIONS, rankMoves, SLOW_MS, speedOf, splitByPage, type RankRow, type Speed } from '@/lib/keywords/view'
import { parsePeriod } from '@/lib/period'
import { getRepo } from '@/lib/repo'
import { buildSeoActions, type SeoActionKey } from '@/lib/rules/seo-actions'
import { getSessionProfile } from '@/lib/users/session'
import { loadDomainRows, type DomainRow } from '@/lib/views'
import { CheckNowButton, DomainSelect, RefreshButton } from './controls'

export const maxDuration = 60

type SP = Promise<Record<string, string | string[] | undefined>>
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? ''
const ICON: Record<SeoActionKey, string> = { low_ctr_high_impr: '🎯', page_two: '📈', low_ctr: '✍', deep_position: '🔧', low_clicks: '⚡' }
const TEXT: Record<Speed, string> = { ok: 'text-ok', warn: 'text-warn', bad: 'text-bad' }
const BAR: Record<Speed, string> = { ok: 'bg-ok', warn: 'bg-warn', bad: 'bg-bad' }

type Row = RankRow & { name?: string }

function KeywordList({ title, cls, rows, empty }: { title: string; cls: string; rows: Row[]; empty: string }) {
  return (
    <div>
      <div className={`mb-1.5 text-[11px] font-bold ${cls}`}>{title}</div>
      {rows.length === 0 ? <p className="py-3 text-xs text-faint">{empty}</p> : rows.map(k => (
        <div key={(k.name ?? '') + k.query} className="flex items-center gap-2.5 border-b border-line/60 py-2 text-xs last:border-0">
          <div title="Vị trí trung bình" className={`tabular w-9 shrink-0 text-center text-sm font-bold ${k.position <= 5 ? 'text-ok' : k.position <= 15 ? '' : 'text-faint'}`}>{k.position.toFixed(1)}</div>
          <div className="min-w-0 flex-1">
            <div className="truncate font-medium" title={k.query}>{k.query}</div>
            {k.name && <div className="text-[11px] text-faint">{k.name}</div>}
          </div>
          <div className={`tabular shrink-0 font-bold ${k.delta === null || Math.abs(k.delta) < 0.05 ? 'text-faint' : k.delta > 0 ? 'text-ok' : 'text-bad'}`}>
            {k.delta === null ? '–' : `${k.delta > 0 ? '+' : ''}${k.delta.toFixed(1)}`}
          </div>
        </div>
      ))}
    </div>
  )
}

const Box = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="rounded-lg bg-bg p-3">
    <div className="mb-1 text-[11px] text-faint">{label}</div>
    {children}
  </div>
)

function channelStatus(r: DomainRow) {
  const p = r.cur.position
  return p <= 10 ? '🟢 Phát triển tốt' : p <= 20 ? '🟡 Cần tối ưu' : '🔴 Cần cải thiện'
}

export default async function KeywordsPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams
  const repo = await getRepo()
  const end = repo.dataEnd()
  // Từ khóa của web đang chọn (hoặc cả hệ thống) đọc cùng đợt với các khối khác, không đợi danh sách web.
  const wanted = one(sp.domain) || undefined
  const ranksP = repo.keywordRanks(end, wanted)
  ranksP.catch(() => {})   // nếu nhánh đọc lại bên dưới được dùng thì lỗi vẫn ném ở chỗ await
  const [me, rows, barsOf, lastOf, lastOk] = await Promise.all([
    repo.tasksSupported ? getSessionProfile() : null,
    loadDomainRows(repo, parsePeriod({}, end)),
    repo.uptimeBars(),
    repo.lastChecks(30),
    repo.lastChecks(30, true),
  ])
  const isAdmin = me?.role === 'admin' && me.status === 'active'
  const canCreate = TASKS_ENABLED && isAdmin

  const withData = rows.filter(r => r.hasData)
  const options = withData.map(r => ({ value: r.domain.hostname, label: r.domain.displayName }))

  const actFilter = one(sp.act)
  const actions = withData
    .filter(r => !actFilter || r.domain.hostname === actFilter)
    .flatMap(r => buildSeoActions(r.domain.hostname, r.cur).map(a => ({ ...a, name: r.domain.displayName })))
    .sort((a, b) => (a.priority === b.priority ? 0 : a.priority === 'high' ? -1 : 1))

  // Uptime: web có số liệu hoặc từng truy cập được trong 30 ngày. Domain chưa deploy không liệt kê.
  const monitored = rows.filter(r => r.hasData || r.sessions !== null || lastOk.has(r.domain.hostname))

  const selected = withData.find(r => r.domain.hostname === one(sp.domain))
  // Tên web không có số liệu (hoặc không có) thì xem cả hệ thống như trước: đọc lại không giới hạn web.
  const ranks = selected || !wanted ? await ranksP : await repo.keywordRanks(end)
  const keywords = (selected ? [selected] : withData).flatMap(r =>
    (ranks.get(r.domain.hostname) ?? []).map(k => ({ ...k, name: selected ? undefined : r.domain.displayName })))

  return (
    <>
      <h1 className="sr-only">Keywords &amp; Uptime</h1>

      {TASKS_ENABLED && <Panel title="SEO Action Recommendations" sub="Nhiệm vụ ưu tiên, tính từ số Search Console 28 ngày gần nhất"
        action={<div className="flex flex-wrap items-center gap-2"><DomainSelect param="act" value={actFilter} empty="Tất cả domains" options={options} /><RefreshButton /></div>}>
        {actions.length === 0 ? <p className="p-5 text-center text-[13px] text-faint">✅ Không có vấn đề SEO ưu tiên nào cho các domain đang xem.</p> : (
          <ul className="px-4 py-1">
            {actions.slice(0, 15).map((a, i) => (
              <li key={i} className="flex items-start gap-2.5 border-b border-line/60 py-2.5 last:border-0">
                <span className="text-xl leading-none" aria-hidden>{ICON[a.key]}</span>
                <div className="min-w-0 flex-1">
                  <div className="mb-0.5 flex flex-wrap items-center gap-1.5">
                    <Link href={`/domains/${a.hostname}`} className="text-xs font-bold hover:text-accent">{a.name}</Link>
                    <span className={`rounded-lg px-1.5 py-px text-[10px] font-bold ${a.priority === 'high' ? 'bg-bad/15 text-bad' : 'bg-warn/15 text-warn'}`}>{a.priority === 'high' ? 'HIGH' : 'MEDIUM'}</span>
                  </div>
                  <div className="text-xs text-muted">{a.task}</div>
                </div>
                {canCreate && <Link href={`/tasks?new=1&host=${encodeURIComponent(a.hostname)}&action=${a.key}`} className="rounded-lg border border-line px-2.5 py-1 text-xs hover:bg-line/50">Tạo việc</Link>}
              </li>
            ))}
          </ul>
        )}
        {actions.length > 15 && <p className="px-4 pb-3 text-[11px] text-faint">Đang hiện 15/{actions.length}, chọn domain để xem riêng.</p>}
      </Panel>}
      {!TASKS_ENABLED && <p className="text-xs text-muted">Gợi ý việc cần làm đã chuyển sang <Link href="/audit?kind=data" className="text-accent hover:underline">trang Audit</Link>.</p>}

      <Panel title="Kiểm tra Uptime · Tốc độ Server" sub={`Trạng thái 24 giờ · ${monitored.length}/${rows.length} domain đang hoạt động`}
        action={isAdmin ? <CheckNowButton /> : undefined}>
        <div className="grid gap-3 p-4 sm:grid-cols-[repeat(auto-fill,minmax(240px,1fr))]">
          {monitored.map(r => {
            const last = lastOf.get(r.domain.hostname)
            const bars = barsOf.get(r.domain.hostname) ?? barsFromHours([])
            const speed = last ? speedOf(last.ok, last.responseMs) : null
            return (
              <div key={r.domain.hostname} className="rounded-lg border border-line bg-card p-3.5">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <Link href={`/domains/${r.domain.hostname}`} className="min-w-0 hover:text-accent">
                    <div className="truncate text-[13px] font-semibold">{r.domain.displayName}</div>
                    <div className="truncate text-[11px] text-faint">{r.domain.hostname}</div>
                  </Link>
                  <div className={`tabular shrink-0 text-[15px] font-bold ${speed ? TEXT[speed] : 'text-faint'}`}>
                    {!last ? 'chưa đo' : !last.ok ? '✗ DOWN' : `${speed === 'ok' ? '✓' : speed === 'warn' ? '⚡' : '⚠'} ${fmtNum(last.responseMs ?? 0)}ms`}
                  </div>
                </div>
                <div className="mb-1.5 flex gap-0.5">
                  {bars.map((b, i) => (
                    <div key={i} className={`h-6 flex-1 rounded-sm ${b.speed ? BAR[b.speed] : 'bg-line opacity-60'}`}
                      title={b.speed ? `${23 - i} giờ trước: ${b.checks} lần đo${b.avgMs !== null ? `, TB ${b.avgMs}ms` : ', lỗi'}` : `${23 - i} giờ trước: không đo`} />
                  ))}
                </div>
                <div className="flex justify-between text-[11px] text-faint"><span>24h trước</span><span>{bars.filter(b => b.speed).length}/24 giờ có đo</span><span>Bây giờ</span></div>
              </div>
            )
          })}
        </div>
        <p className="mx-4 mb-4 rounded-lg bg-bg px-3 py-2.5 text-[11px] text-faint">
          <b>Hướng dẫn đọc:</b> ✓ dưới {FAST_MS}ms = tốt · ⚡ {FAST_MS}–{SLOW_MS}ms = trung bình · ⚠ trên {SLOW_MS}ms = máy chủ chậm, cần CDN/caching · ✗ DOWN = lỗi server/DNS, liên hệ hosting. Ô xám là giờ không có lần đo.
        </p>
      </Panel>

      <Panel title="Phân tích Keyword theo Domain" sub="Tăng hạng · Giảm hạng · Trạng thái kênh"
        action={<DomainSelect param="domain" value={selected?.domain.hostname ?? ''} empty="-- Chọn domain --" options={options} />}>
        <div className="p-4">
          {selected ? (
            <>
              <div className="mb-3 grid gap-3 sm:grid-cols-2">
                <Box label="Trạng thái kênh (theo vị trí trung bình)">
                  <div className="text-[13px] font-semibold">{channelStatus(selected)}</div>
                  <Link href={`/domains/${selected.domain.hostname}`} className="text-[11px] text-accent hover:underline">Xem chi tiết domain →</Link>
                </Box>
                <Box label="Chỉ số 28 ngày">
                  <div className="tabular text-xs">Clicks: <b>{fmtNum(selected.cur.clicks)}</b> · CTR: <b>{(selected.cur.ctr * 100).toFixed(1)}%</b> · Pos: <b>{selected.cur.position.toFixed(1)}</b></div>
                  <div className="tabular mt-0.5 text-[11px] text-faint">Impressions: <b>{fmtNum(selected.cur.impressions)}</b></div>
                </Box>
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <KeywordList title="↑ Keyword vị trí tốt (top 10)" cls="text-ok" rows={splitByPage(keywords).top} empty="Không có keyword đủ lượt hiển thị trong top 10." />
                <KeywordList title="↓ Keyword cần tối ưu (vị trí trên 10)" cls="text-bad" rows={splitByPage(keywords).beyond} empty="Không có keyword đủ lượt hiển thị ngoài top 10." />
              </div>
            </>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              <KeywordList title="↑ Keyword tăng hạng (toàn hệ thống)" cls="text-ok" rows={rankMoves(keywords).up} empty="Chưa có keyword tăng hạng đáng kể." />
              <KeywordList title="↓ Keyword giảm hạng (toàn hệ thống)" cls="text-bad" rows={rankMoves(keywords).down} empty="Chưa có keyword giảm hạng đáng kể." />
            </div>
          )}
          <p className="mt-2.5 text-center text-[11px] text-faint">
            Số bên trái là vị trí trung bình 7 ngày; số bên phải là số bậc thay đổi so với 7 ngày trước. Chỉ tính keyword có từ {MIN_IMPRESSIONS} lượt hiển thị mỗi kỳ.
          </p>
        </div>
      </Panel>

      <Panel title="🔍 Keyword Research (keywordplanner.vn)" sub="Volume · CPC · Độ khó · Gợi ý từ khóa tiếng Việt"
        action={<span className="rounded-lg bg-bg px-2 py-0.5 text-[10px] text-faint">Chưa làm</span>}>
        <div className="p-4">
          <div className="mb-2 flex flex-wrap gap-2">
            <input disabled aria-label="Từ khóa" placeholder="Nhập từ khóa hoặc danh sách từ khóa" className="min-w-[200px] flex-1 cursor-not-allowed rounded-lg border border-line bg-bg px-3 py-2 text-[13px]" />
            <select disabled aria-label="Kiểu tra cứu" className="cursor-not-allowed rounded-lg border border-line bg-bg px-2.5 py-2 text-xs text-faint"><option>💡 Keyword Ideas</option></select>
            <button type="button" disabled className="cursor-not-allowed rounded-lg border border-line px-4 py-2 text-xs font-semibold text-faint">Tìm kiếm →</button>
          </div>
          <p className="text-xs text-faint">Chức năng này chưa làm: cần gói KeywordPlanner có API.</p>
        </div>
      </Panel>
    </>
  )
}
