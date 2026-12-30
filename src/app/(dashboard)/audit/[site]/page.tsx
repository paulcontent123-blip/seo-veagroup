import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { Panel } from '@/components/ui'
import { getRepo } from '@/lib/repo'
import { type AppliedRow, loadApplied } from '@/lib/seo/applied'
import { autoKeyFor, parseAutoSetting, previewAutoFixes } from '@/lib/seo/autorun'
import { BATCH_CAP, planBatch } from '@/lib/seo/batch'
import { crawlTimes, googleTimes, noGscAccess } from '@/lib/seo/by-page'
import { FIX_LABEL, fixModeOf, isFixableSite } from '@/lib/seo/fixes'
import { findIssues, ISSUE_LABEL } from '@/lib/seo/rules'
import { viewData } from '@/lib/seo/site-view'
import { DEMO_SITE, loadAudit, loadLatestScans } from '@/lib/seo/store'
import { loadTracking } from '@/lib/seo/tracking-io'
import { createClient } from '@/lib/supabase/server'
import { getSessionProfile } from '@/lib/users/session'
import { AutoFixPanel } from '../AutoFixPanel'
import { DataGuidePanel } from '../DataGuidePanel'
import { OnlyFix, SiteViews } from '../SiteViews'
import { SpeedPanel } from '../SpeedPanel'
import { TrackingPanel } from '../TrackingPanel'
import { BatchFixButton, CheckInstallButton, RefreshAppliedButton, RevertBatchButton, RevertButton, ScanButton } from '../forms'
import { fmtDateTime } from '@/lib/format'

export const maxDuration = 120   // một lượt Tự sửa trên web thật gồm vài lần quét và báo web làm mới (thay đổi 028)

export default async function SiteAuditPage({ params }: { params: Promise<{ site: string }> }) {
  // Bộ lọc trên địa chỉ (view, sev, way) do SiteViews đọc ở trình duyệt, đổi bộ lọc không dựng lại trang này.
  const site = decodeURIComponent((await params).site)
  const repo = await getRepo()
  if (!repo.tasksSupported) notFound()
  const isDemo = site === DEMO_SITE
  const canFix = isFixableSite(site)   // web đã cài gói nhận sửa đổi

  // Danh sách web và dữ liệu đọc cùng lúc; web không tồn tại vẫn ra 404 (xét trước khi nhận dữ liệu).
  const domainP = isDemo ? Promise.resolve(undefined) : repo.listDomains().then(list => list.find(d => d.hostname === site))
  const dataP = createClient().then(sb => Promise.all([
    getSessionProfile(), loadLatestScans(sb, site), loadAudit(sb, site),
    canFix ? loadApplied(sb, site).then(data => ({ data })) : Promise.resolve({ data: [] as AppliedRow[] }),
    canFix ? sb.from('app_settings').select('value').eq('key', autoKeyFor(site)).maybeSingle() : Promise.resolve({ data: null }),
    loadTracking(sb, site),
    isDemo ? Promise.resolve({ data: null }) : sb.from('domains').select('gsc_site_url').eq('hostname', site).maybeSingle(),
  ]))
  void dataP.catch(() => {})   // ra 404 thì lỗi đọc dữ liệu không được thành lỗi chưa xử lý
  const domain = await domainP
  if (!isDemo && !domain) notFound()
  const name = domain?.displayName ?? 'Site mẫu'
  const [me, scans, audit, overrides, autoRow, tracking, gsc] = await dataP
  const isAdmin = me?.role === 'admin'
  const autoSetting = parseAutoSetting(autoRow.data?.value)
  const pages = audit.rows.map(r => r.page)
  const issues = findIssues(pages, audit.siteChecks.get(site))
  // Bộ lọc "Sửa được" chỉ có ở web đã cài gói (thay đổi 016): gom các lỗi có nút Sửa hoặc ô nhập lên một chỗ.
  const fixableCodes = isDemo ? [] : [...new Set(issues.map(i => i.code))].filter(code => fixModeOf(site, code) !== null)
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

      {/* Khối tự đọc số liệu và tự ẩn khi web đủ số; Suspense để trang không phải chờ. */}
      {!isDemo && <Suspense fallback={null}><DataGuidePanel site={site} noAccess={noGscAccess(pages, gsc.data)} isAdmin={isAdmin} /></Suspense>}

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

      {batchPlans.length > 0 && (
        <OnlyFix><Panel title="Sửa hàng loạt" sub={`Một lần bấm cho cả loại lỗi, tối đa ${BATCH_CAP} trang mỗi đợt, hoàn tác được cả đợt`}>
          <ul>{batchPlans.map(({ code, plan }) => (
            <li key={code} className="flex flex-wrap items-center gap-3 border-b border-line/60 px-4 py-2 text-xs last:border-0">
              <span className="min-w-0 flex-1 basis-48"><b>{ISSUE_LABEL[code]}</b> <span className="text-muted">· {plan.total} trang{plan.remaining ? `, đợt này ${plan.items.length}` : ''}</span></span>
              <BatchFixButton site={site} code={code} label={ISSUE_LABEL[code]} paths={plan.items.map(i => i.path)} total={plan.total} />
            </li>
          ))}</ul>
        </Panel></OnlyFix>
      )}

      {!isDemo && <SpeedPanel site={site} pages={pages} isAdmin={isAdmin} />}

      <TrackingPanel site={site} crawled={crawlTimes(pages)} rows={tracking} canFix={canFix} />

      <SiteViews site={site} data={viewData(pages, issues, tracking, fixableCodes)} noAccess={noGscAccess(pages, gsc.data)} times={googleTimes(pages)} />
      <p className="text-xs text-muted">
        Bản đề xuất là nháp ghép từ nội dung của chính trang, cần người đọc lại. Ngưỡng độ dài là quy ước phổ biến, không phải quy định của Google.
        Công cụ đọc HTML máy chủ trả về, nội dung chỉ hiện bằng JavaScript sẽ không được tính.
        {!canFix && ' Web này cần sửa trực tiếp trong mã nguồn của web, sau đó bấm Quét lại.'}
      </p>
    </>
  )
}
