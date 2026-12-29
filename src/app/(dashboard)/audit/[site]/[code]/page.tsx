import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Panel } from '@/components/ui'
import { fmtDateTime } from '@/lib/format'
import { getRepo } from '@/lib/repo'
import { loadApplied } from '@/lib/seo/applied'
import { BATCH_CAP, planBatch } from '@/lib/seo/batch'
import { criteriaOf } from '@/lib/seo/catalog'
import { crawlTimes, pageHref, readablePath } from '@/lib/seo/by-page'
import { isFixableSite } from '@/lib/seo/fixes'
import { GUIDE } from '@/lib/seo/guide'
import { findIssues, HOW_TO, ISSUE_LABEL, type IssueCode, type IssueSeverity } from '@/lib/seo/rules'
import { DEMO_SITE, loadAudit } from '@/lib/seo/store'
import { FIX_WAY_HELP, FIX_WAY_SHORT, fixWayOf, summarize } from '@/lib/seo/tracking'
import { loadTracking } from '@/lib/seo/tracking-io'
import { createClient } from '@/lib/supabase/server'
import { getSessionProfile } from '@/lib/users/session'
import { IssueRows } from '../../IssueRows'
import { BatchFixButton, ScanButton } from '../../forms'
import { GoogleReread } from '../../TrackingPanel'
import { WAY_CHIP } from '../../way-style'

export const maxDuration = 120   // một lượt Tự sửa trên web thật gồm vài lần quét và báo web làm mới (thay đổi 028)

const SEV: Record<IssueSeverity, { label: string; cls: string }> = {
  high: { label: 'High', cls: 'bg-bad/15 text-bad' },
  medium: { label: 'Medium', cls: 'bg-warn/15 text-warn' },
  low: { label: 'Medium', cls: 'bg-warn/15 text-warn' },
}
const ROWS = 50

/** Trang chi tiết một loại lỗi của một web: giải thích, các bước sửa, ai làm gì, tiến độ, danh sách trang. */
export default async function IssueDetailPage({ params }: { params: Promise<{ site: string; code: string }> }) {
  const { site: rawSite, code: rawCode } = await params
  const site = decodeURIComponent(rawSite)
  if (!Object.hasOwn(ISSUE_LABEL, rawCode)) notFound()
  const code = rawCode as IssueCode

  const repo = await getRepo()
  if (!repo.tasksSupported) notFound()
  const isDemo = site === DEMO_SITE
  const canFix = isFixableSite(site)

  // Danh sách web và dữ liệu đọc cùng lúc; web không tồn tại vẫn ra 404 (xét trước khi nhận dữ liệu).
  const domainP = isDemo ? Promise.resolve(undefined) : repo.listDomains().then(list => list.find(d => d.hostname === site))
  const dataP = createClient().then(sb => Promise.all([
    getSessionProfile(), loadAudit(sb, site), loadTracking(sb, site), canFix ? loadApplied(sb, site) : Promise.resolve([]),
  ]))
  void dataP.catch(() => {})   // ra 404 thì lỗi đọc dữ liệu không được thành lỗi chưa xử lý
  const domain = await domainP
  if (!isDemo && !domain) notFound()
  const name = domain?.displayName ?? 'Site mẫu'
  const [me, audit, tracking, applied] = await dataP
  const isAdmin = me?.role === 'admin'
  const pages = audit.rows.map(r => r.page)
  const allIssues = findIssues(pages, audit.siteChecks.get(site))
  const mine = allIssues.filter(i => i.code === code)
  const way = fixWayOf(code)
  const guide = GUIDE[code]
  const severity = mine.reduce<IssueSeverity>((w, i) => (i.severity === 'high' ? 'high' : w), mine[0]?.severity ?? 'medium')
  const track = (tracking ?? []).filter(r => r.code === code)
  const prog = summarize(track)
  const fixedRows = track.filter(r => r.status === 'fixed').sort((a, b) => (b.fixedAt ?? '').localeCompare(a.fixedAt ?? ''))
  const reopened = track.filter(r => r.status === 'reopened')
  const plan = canFix && isAdmin && !isDemo ? planBatch(site, allIssues, applied, code) : null
  const criteria = criteriaOf(code)
  const crawled = crawlTimes(pages)

  return (
    <>
      <Link href={`/audit/${site}`} className="text-xs text-muted hover:text-fg">← {name}</Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg font-bold">{ISSUE_LABEL[code]}</h1>
            {mine.length > 0 && <span className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${SEV[severity].cls}`}>{SEV[severity].label}</span>}
            <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${WAY_CHIP[way]}`}>Cách {way} · {FIX_WAY_SHORT[way]}</span>
          </div>
          <p className="text-xs text-muted">{name} · {mine.length > 0 ? `${mine.length} trang đang bị lỗi này` : 'hiện không còn trang nào bị lỗi này'}{criteria.length > 0 && <> · tiêu chí liên quan: {criteria.join(', ')}</>}</p>
        </div>
        {isAdmin && <ScanButton site={site} label="Quét lại" strong />}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Panel title="Lỗi này là gì">
            <p className="px-4 py-3 text-sm">{guide?.why ?? mine[0]?.message ?? ISSUE_LABEL[code]}</p>
          </Panel>

          <Panel title="Các bước sửa">
            <div className="space-y-3 px-4 py-3 text-sm">
              {guide ? (
                <ol className="list-decimal space-y-1.5 pl-5">{guide.steps.map((s, n) => <li key={n}>{s}</li>)}</ol>
              ) : (
                <p>{HOW_TO[code] ?? 'Sửa theo thông báo của từng trang ở bên dưới.'}</p>
              )}
              {guide && <p className="rounded-lg bg-ok/10 px-3 py-2 text-xs"><b className="text-ok">Xong khi:</b> {guide.verify}</p>}
            </div>
          </Panel>

          <Panel title={`Các trang bị lỗi${mine.length ? ` (${mine.length})` : ''}`} sub={mine.length > ROWS ? `Đang hiện ${ROWS} trang đầu` : undefined}>
            {mine.length === 0
              ? <p className="p-6 text-center text-sm text-muted">Không còn trang nào bị lỗi này ở lần quét gần nhất.</p>
              : <IssueRows site={site} issues={mine.slice(0, ROWS)} pages={new Map(pages.map(p => [p.url, p]))} brand={domain?.displayName ?? 'VEA Demo'} canFix={canFix} isAdmin={isAdmin} isDemo={isDemo} />}
          </Panel>
        </div>

        <div className="space-y-4">
          <Panel title="Ai làm gì">
            <div className="space-y-2 px-4 py-3 text-xs">
              <p>{FIX_WAY_HELP[way]}</p>
              {way !== 3 && !canFix && <p className="text-warn">Web này chưa cài gói nhận sửa đổi nên phần hệ thống làm hiện phải làm tay.</p>}
            </div>
          </Panel>

          {plan && plan.total >= 2 && (
            <Panel title="Sửa hàng loạt" sub={`Tối đa ${BATCH_CAP} trang mỗi đợt, hoàn tác được cả đợt`}>
              <div className="flex flex-wrap items-center gap-3 px-4 py-3 text-xs">
                <span className="min-w-0 flex-1">{plan.total} trang cần sửa{plan.remaining ? `, đợt này ${plan.items.length}` : ''}</span>
                <BatchFixButton site={site} code={code} label={ISSUE_LABEL[code]} paths={plan.items.map(i => i.path)} total={plan.total} />
              </div>
            </Panel>
          )}

          <Panel title="Tiến độ loại lỗi này">
            {tracking === null ? (
              <p className="px-4 py-3 text-xs text-muted">Theo dõi tiến độ chưa bật (chưa áp migration).</p>
            ) : track.length === 0 ? (
              <p className="px-4 py-3 text-xs text-muted">Chưa có dữ liệu: quét thêm một lần để có mốc.</p>
            ) : (
              <div className="space-y-2 px-4 py-3 text-xs">
                <div className="tabular"><b className="text-base">{prog.fixed} / {prog.fixed + prog.open}</b> <span className="text-muted">đã sửa · {prog.open} còn mở</span></div>
                {reopened.length > 0 && <p className="text-bad">{reopened.length} trang bị lỗi quay lại sau khi đã sửa.</p>}
                {fixedRows.length > 0 && (
                  <ul className="space-y-1">{fixedRows.slice(0, 10).map(r => (
                    <li key={r.url}><Link href={pageHref(site, r.path)} className="break-all font-medium hover:text-accent">{readablePath(r.path)}</Link> <span className="text-muted">· {r.fixedAt ? fmtDateTime(r.fixedAt) : ''}</span>{' '}
                      <span className={`rounded px-1.5 py-0.5 ${r.fixedVia === 'dashboard' ? 'bg-accent/10 text-accent' : 'bg-line text-muted'}`}>{r.fixedVia === 'dashboard' ? 'bằng dashboard' : 'ngoài dashboard'}</span>{' '}<GoogleReread row={r} crawled={crawled} /></li>
                  ))}</ul>
                )}
              </div>
            )}
          </Panel>
        </div>
      </div>
    </>
  )
}
