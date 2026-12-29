import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Panel } from '@/components/ui'
import { getRepo } from '@/lib/repo'
import { type AppliedRow, loadApplied } from '@/lib/seo/applied'
import { autoKeyFor, parseAutoSetting, previewAutoFixes } from '@/lib/seo/autorun'
import { BATCH_CAP, planBatch } from '@/lib/seo/batch'
import { crawlTimes, googleTimes, groupByPage, noGscAccess } from '@/lib/seo/by-page'
import { FIX_LABEL, fixModeOf, isFixableSite } from '@/lib/seo/fixes'
import { countBySeverity, findIssues, ISSUE_LABEL, type Issue, type IssueSeverity } from '@/lib/seo/rules'
import { DEMO_SITE, loadAudit, loadLatestScans } from '@/lib/seo/store'
import { loadTracking } from '@/lib/seo/tracking-io'
import { FIX_WAY_HELP, FIX_WAY_SHORT, fixWayOf, type FixWay } from '@/lib/seo/tracking'
import { createClient } from '@/lib/supabase/server'
import { getSessionProfile } from '@/lib/users/session'
import { AutoFixPanel } from '../AutoFixPanel'
import { PageTable } from '../PageTable'
import { TrackingPanel } from '../TrackingPanel'
import { WAY_CHIP } from '../way-style'
import { BatchFixButton, CheckInstallButton, RefreshAppliedButton, RevertBatchButton, RevertButton, ScanButton } from '../forms'
import { fmtDateTime } from '@/lib/format'

export const maxDuration = 120   // một lượt Tự sửa trên web thật gồm vài lần quét và báo web làm mới (thay đổi 028)

type SP = Promise<Record<string, string | string[] | undefined>>
const SEV: Record<IssueSeverity, { label: string; cls: string }> = {
  high: { label: 'High', cls: 'bg-bad/15 text-bad' },
  medium: { label: 'Medium', cls: 'bg-warn/15 text-warn' },
  low: { label: 'Medium', cls: 'bg-warn/15 text-warn' },   // chỉ còn 2 mức: mức thấp gộp vào Medium
}
const SEV_RANK: Record<IssueSeverity, number> = { high: 0, medium: 1, low: 2 }

export default async function SiteAuditPage({ params, searchParams }: { params: Promise<{ site: string }>; searchParams: SP }) {
  const site = decodeURIComponent((await params).site)
  const sev = String((await searchParams).sev ?? '')
  const byPage = String((await searchParams).view ?? '') === 'trang'
  const wayN = Number(String((await searchParams).way ?? ''))
  const way: FixWay | null = wayN === 1 || wayN === 2 || wayN === 3 ? wayN : null
  const repo = await getRepo()
  if (!repo.tasksSupported) notFound()
  const isDemo = site === DEMO_SITE
  const domain = isDemo ? null : (await repo.listDomains()).find(d => d.hostname === site)
  if (!isDemo && !domain) notFound()
  const name = domain?.displayName ?? 'Site mẫu'
  const canFix = isFixableSite(site)   // web đã cài gói nhận sửa đổi

  const sb = await createClient()
  const [me, scans, audit, overrides, autoRow, tracking, gsc] = await Promise.all([
    getSessionProfile(), loadLatestScans(sb, site), loadAudit(sb, site),
    canFix ? loadApplied(sb, site).then(data => ({ data })) : Promise.resolve({ data: [] as AppliedRow[] }),
    canFix ? sb.from('app_settings').select('value').eq('key', autoKeyFor(site)).maybeSingle() : Promise.resolve({ data: null }),
    loadTracking(sb, site),
    isDemo ? Promise.resolve({ data: null }) : sb.from('domains').select('gsc_site_url').eq('hostname', site).maybeSingle(),
  ])
  const isAdmin = me?.role === 'admin'
  const autoSetting = parseAutoSetting(autoRow.data?.value)
  const pages = audit.rows.map(r => r.page)
  const issues = findIssues(pages, audit.siteChecks.get(site))
  const counts = countBySeverity(issues)
  // Bộ lọc "Sửa được" chỉ có ở web đã cài gói (thay đổi 016): gom các lỗi có nút Sửa hoặc ô nhập lên một chỗ.
  const fixables = isDemo ? [] : issues.filter(i => fixModeOf(site, i.code) !== null)
  const base = (sev === 'fix' ? fixables : issues).filter(i => !way || fixWayOf(i.code) === way)
  const list = sev && sev !== 'fix' ? base.filter(i => (sev === 'high') === (i.severity === 'high')) : base
  const wayCount = { 1: 0, 2: 0, 3: 0 } as Record<FixWay, number>
  for (const i of issues) wayCount[fixWayOf(i.code)]++
  /** Đường dẫn giữ nguyên bộ lọc đang chọn, chỉ đổi phần được nêu. */
  const href = (o: { sev?: string; way?: FixWay | null; byPage?: boolean }) => {
    const q = new URLSearchParams()
    const sv = o.sev ?? sev, w = o.way === undefined ? way : o.way
    if (sv) q.set('sev', sv)
    if (w) q.set('way', String(w))
    if (o.byPage ?? byPage) q.set('view', 'trang')
    return q.size ? `/audit/${site}?${q}` : `/audit/${site}`
  }
  const scan = scans.get(site)
  const applied = (overrides.data ?? []) as AppliedRow[]
  // Các sửa đổi cùng một đợt (từ 2 trang còn áp dụng) gom thành một dòng; còn lại hiện lẻ như cũ.
  const byBatch = new Map<string, AppliedRow[]>()
  for (const o of applied) if (o.batch_id) byBatch.set(o.batch_id, [...(byBatch.get(o.batch_id) ?? []), o])
  const batches = [...byBatch].filter(([, rows]) => rows.length > 1)
  const inBatch = new Set(batches.flatMap(([, rows]) => rows.map(r => r.id)))
  const singles = applied.filter(o => !inBatch.has(o.id))
  // Sửa hàng loạt: mỗi loại lỗi bấm-một-lần còn từ 2 trang cần sửa là một dòng. Danh sách trang thật do máy chủ lấy lại khi bấm.
  const batchPlans = canFix && !isDemo && isAdmin
    ? [...new Set(issues.map(i => i.code))].map(code => ({ code, plan: planBatch(site, issues, applied, code) })).flatMap(x => (x.plan && x.plan.total >= 2 ? [{ code: x.code, plan: x.plan }] : []))
    : []
  // Gom theo loại lỗi: cách sửa giống nhau cho mọi trang, nên chỉ ghi một lần ở đầu nhóm. Nhóm nặng và nhiều trang lên trước.
  // Tiến độ từng loại lỗi (đã sửa / còn mở) lấy từ bảng theo dõi.
  const progressOf = new Map<string, { fixed: number; open: number }>()
  for (const r of tracking ?? []) {
    const p = progressOf.get(r.code) ?? { fixed: 0, open: 0 }
    if (r.status === 'fixed') p.fixed++; else p.open++
    progressOf.set(r.code, p)
  }
  const groups = [...list.reduce((m, i) => m.set(i.code, [...(m.get(i.code) ?? []), i]), new Map<Issue['code'], Issue[]>())]
    .map(([code, items]) => ({ code, items, severity: items.reduce((w, i) => (SEV_RANK[i.severity] < SEV_RANK[w] ? i.severity : w), items[0].severity) }))
    .sort((a, b) => SEV_RANK[a.severity] - SEV_RANK[b.severity] || b.items.length - a.items.length)
  // Cách xem "Từng trang" (thay đổi 032): cùng danh sách lỗi đã lọc, nên tổng luôn khớp với cách xem theo loại lỗi.
  const filtered = !!sev || !!way
  const paged = byPage ? groupByPage(pages, list, tracking) : null
  const pageRows = (paged?.rows ?? []).filter(p => !filtered || p.issues.length > 0)

  return (
    <>
      <Link href="/audit?kind=seo" className="text-xs text-muted hover:text-fg">← Audit</Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold">{name}</h1>
          <p className="text-xs text-muted">
            {scan ? `Quét lúc ${fmtDateTime(scan.startedAt)} · ${pages.length} trang` : 'Chưa quét lần nào'}
            {isDemo && <> · <a href="/demo-site" target="_blank" rel="noopener noreferrer" className="text-accent">Mở site mẫu ↗</a></>}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && canFix && !isDemo && <CheckInstallButton site={site} />}
          {isAdmin && <ScanButton site={site} label={scan ? 'Quét lại' : 'Quét ngay'} strong />}
        </div>
      </div>

      {scan?.status === 'failed' && <p className="rounded-lg border border-bad/30 bg-bad/10 px-4 py-2 text-sm text-bad">Lần quét gần nhất thất bại: {scan.error}</p>}
      {scan && scan.notes.length > 0 && <p className="text-xs text-muted">Ghi chú khi quét: {scan.notes.join(' · ')}</p>}

      {canFix && <AutoFixPanel site={site} isDemo={isDemo} isAdmin={isAdmin} setting={autoSetting} preview={autoSetting.enabledAt ? null : previewAutoFixes(site, issues, applied, new Date().toISOString())} />}

      {canFix && applied.length > 0 && (
        <details open={applied.length <= 2} className="group rounded-xl border border-line bg-card">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-2.5 text-sm">
            <span className="text-muted group-open:hidden">▸</span><span className="hidden text-muted group-open:inline">▾</span>
            <span className="font-semibold">Đang áp dụng</span>
            <span className="tabular rounded-full bg-line px-2 py-0.5 text-[11px] font-semibold">{applied.length}</span>
            <span className="text-xs text-muted">sửa đổi · web đọc các giá trị này từ CRM</span>
          </summary>
          {isAdmin && <div className="flex justify-end border-t border-line/60 px-4 py-1.5"><RefreshAppliedButton site={site} /></div>}
          <div className="max-h-64 overflow-y-auto border-t border-line/60">
          <ul>{batches.map(([id, rows]) => (
            <li key={id} className="flex flex-wrap items-start gap-3 border-b border-line/60 px-4 py-1 text-xs last:border-0">
              <details className="min-w-0 flex-1 basis-64">
                <summary className="cursor-pointer"><span className="font-semibold">Đợt {rows.length} trang</span> <span className="rounded bg-line px-1.5 py-0.5 text-muted">{FIX_LABEL[rows[0].field] ?? rows[0].field}</span> <span className="text-muted">· {fmtDateTime(rows[0].applied_at)}</span></summary>
                <ul className="mt-1 space-y-1">{rows.map(o => (
                  <li key={o.id} className="flex items-center gap-2"><span className="min-w-0 flex-1 break-all">{o.path}</span>{isAdmin && <RevertButton id={o.id} />}</li>
                ))}</ul>
              </details>
              {isAdmin && <RevertBatchButton batch={id} count={rows.length} />}
            </li>
          ))}{singles.map(o => (
            <li key={o.id} className="flex flex-wrap items-center gap-3 border-b border-line/60 px-4 py-1 text-xs last:border-0">
              <span className="font-semibold">{o.path}</span><span className="rounded bg-line px-1.5 py-0.5 text-muted">{FIX_LABEL[o.field] ?? o.field}</span>
              {o.applied_by === null && <span className="rounded bg-accent/10 px-1.5 py-0.5 text-accent">tự sửa</span>}
              <span className="min-w-0 flex-1 basis-48">{o.field === 'title' || o.field === 'description' ? o.value : `Đã sửa (trước: ${o.original ?? 'không có'})`}</span>
              {isAdmin && <RevertButton id={o.id} />}
            </li>
          ))}</ul>
          </div>
        </details>
      )}

      {sev === 'fix' && batchPlans.length > 0 && (
        <Panel title="Sửa hàng loạt" sub={`Một lần bấm cho cả loại lỗi, tối đa ${BATCH_CAP} trang mỗi đợt, hoàn tác được cả đợt`}>
          <ul>{batchPlans.map(({ code, plan }) => (
            <li key={code} className="flex flex-wrap items-center gap-3 border-b border-line/60 px-4 py-2 text-xs last:border-0">
              <span className="min-w-0 flex-1 basis-48"><b>{ISSUE_LABEL[code]}</b> <span className="text-muted">· {plan.total} trang{plan.remaining ? `, đợt này ${plan.items.length}` : ''}</span></span>
              <BatchFixButton site={site} code={code} label={ISSUE_LABEL[code]} paths={plan.items.map(i => i.path)} total={plan.total} />
            </li>
          ))}</ul>
        </Panel>
      )}

      <TrackingPanel site={site} crawled={crawlTimes(pages)} rows={tracking} canFix={canFix} activeWay={way} hrefs={{ 1: href({ way: way === 1 ? null : 1 }), 2: href({ way: way === 2 ? null : 2 }), 3: href({ way: way === 3 ? null : 3 }) }} />

      {way && (
        <p className="rounded-lg border border-accent/30 bg-accent/10 px-4 py-2 text-xs text-accent">
          Đang xem <b>Cách {way}: {FIX_WAY_SHORT[way]}</b> ({wayCount[way]} lỗi). {FIX_WAY_HELP[way]} <Link href={href({ way: null })} className="font-semibold underline">Bỏ lọc</Link>
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <div className="mr-2 inline-flex rounded-lg border border-line bg-bg p-0.5">
          {([[false, 'Theo loại lỗi'], [true, 'Từng trang']] as const).map(([v, l]) => (
            <Link key={l} href={href({ byPage: v })} aria-current={byPage === v ? 'true' : undefined}
              className={`rounded-md px-3 py-1 font-semibold ${byPage === v ? 'bg-accent text-white' : 'text-muted hover:bg-line/60'}`}>{l}</Link>
          ))}
        </div>
        {([['', `Tất cả (${issues.length})`], ...(fixables.length || sev === 'fix' ? [['fix', `Sửa được (${fixables.length})`]] as const : []), ['high', `High (${counts.high})`], ['medium', `Medium (${counts.medium + counts.low})`]] as const).map(([v, l]) => (
          <Link key={v} href={href({ sev: v })}
            className={`rounded-lg border px-3 py-1.5 ${sev === v ? 'border-accent bg-accent/15 font-semibold text-accent' : 'border-line text-muted hover:text-fg'}`}>{l}</Link>
        ))}
      </div>

      {paged && pages.length > 0 ? <PageTable site={site} rows={pageRows.map(({ issues: own, ...p }) => ({ ...p, count: own.length }))} common={paged.common.map(i => ({ code: i.code, label: ISSUE_LABEL[i.code], message: i.message }))} scanned={pages.length} noAccess={noGscAccess(pages, gsc.data)} times={googleTimes(pages)} /> : <Panel>
        {list.length === 0 ? (
          <p className="p-8 text-center text-sm text-muted">{pages.length ? 'Không có lỗi ở mức này.' : 'Chưa có dữ liệu. Bấm Quét.'}</p>
        ) : (
          <div>
            <p className="border-b border-line px-4 py-2 text-xs text-muted">{groups.length} loại lỗi, {list.length} trang bị lỗi. Bấm vào một loại lỗi để xem giải thích, các bước sửa và danh sách trang.</p>
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="border-b border-line text-left text-[11px] uppercase tracking-wide text-muted">
                    <th className="px-4 py-2">Mức</th><th className="px-3 py-2">Loại lỗi</th>
                    <th className="px-3 py-2 text-right">Trang</th><th className="px-3 py-2">Cách sửa</th>
                    <th className="px-3 py-2">Đã sửa</th><th className="px-4 py-2" />
                  </tr>
                </thead>
                <tbody className="tabular">
                  {groups.map(g => {
                    const w = fixWayOf(g.code)
                    const pr = progressOf.get(g.code)
                    const total = pr ? pr.fixed + pr.open : 0
                    const to = `/audit/${site}/${g.code}`
                    return (
                      <tr key={g.code} className="border-b border-line/60 last:border-0 hover:bg-line/30">
                        <td className="px-4 py-2.5"><span className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${SEV[g.severity].cls}`}>{SEV[g.severity].label}</span></td>
                        <td className="px-3 py-2.5"><Link href={to} className="font-medium hover:text-accent">{ISSUE_LABEL[g.code]}</Link></td>
                        <td className="px-3 py-2.5 text-right">{g.items.length}</td>
                        <td className="px-3 py-2.5"><span title={FIX_WAY_HELP[w]} className={`whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-semibold ${WAY_CHIP[w]}`}>Cách {w} · {FIX_WAY_SHORT[w]}</span></td>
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
      <p className="text-xs text-muted">
        Bản đề xuất là nháp ghép từ nội dung của chính trang, cần người đọc lại. Ngưỡng độ dài là quy ước phổ biến, không phải quy định của Google.
        Công cụ đọc HTML máy chủ trả về, nội dung chỉ hiện bằng JavaScript sẽ không được tính.
        {!canFix && ' Web này cần sửa trực tiếp trong mã nguồn của web, sau đó bấm Quét lại.'}
      </p>
    </>
  )
}
