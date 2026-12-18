import Link from 'next/link'
import { notFound } from 'next/navigation'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Panel } from '@/components/ui'
import { TASKS_ENABLED } from '@/lib/features'
import { getRepo } from '@/lib/repo'
import { criteriaOf } from '@/lib/seo/catalog'
import { BATCH_CAP, planBatch } from '@/lib/seo/batch'
import { FIX_LABEL, fixFieldOf, fixModeOf, fixPreview, isFixableSite } from '@/lib/seo/fixes'
import { countBySeverity, findIssues, HOW_TO, ISSUE_LABEL, type IssueSeverity } from '@/lib/seo/rules'
import { DEMO_SITE, loadAudit, loadLatestScans } from '@/lib/seo/store'
import { suggestDescription, suggestTitle } from '@/lib/seo/suggest'
import { createClient } from '@/lib/supabase/server'
import { getSessionProfile } from '@/lib/users/session'
import { ApplyForm, AutoFixToggle, BatchFixButton, CheckInstallButton, FixForm, RefreshAppliedButton, RevertBatchButton, RevertButton, ScanButton } from '../forms'
import { fmtDateTime } from '@/lib/format'

export const maxDuration = 60

interface AppliedRow { id: string; path: string; field: string; value: string; original: string | null; applied_at: string; applied_by: string | null; batch_id?: string | null }

/** Sửa đổi đang áp dụng. Chưa chạy migration batch_id thì đọc không có cột đó (trang vẫn chạy, chỉ chưa gom được theo đợt). */
async function loadApplied(sb: SupabaseClient, site: string): Promise<AppliedRow[]> {
  const cols = 'id, path, field, value, original, applied_at, applied_by'
  const q = (c: string) => sb.from('seo_overrides').select(c).eq('site', site).eq('status', 'applied').order('applied_at', { ascending: false })
  const withBatch = await q(`${cols}, batch_id`)
  if (!withBatch.error) return (withBatch.data ?? []) as unknown as AppliedRow[]
  return ((await q(cols)).data ?? []) as unknown as AppliedRow[]
}

type SP = Promise<Record<string, string | string[] | undefined>>
const SEV: Record<IssueSeverity, { label: string; cls: string }> = {
  high: { label: 'High', cls: 'bg-bad/15 text-bad' },
  medium: { label: 'Medium', cls: 'bg-warn/15 text-warn' },
  low: { label: 'Medium', cls: 'bg-warn/15 text-warn' },   // chỉ còn 2 mức: mức thấp gộp vào Medium
}
const SHOWN = 80

export default async function SiteAuditPage({ params, searchParams }: { params: Promise<{ site: string }>; searchParams: SP }) {
  const site = decodeURIComponent((await params).site)
  const sev = String((await searchParams).sev ?? '')
  const repo = await getRepo()
  if (!repo.tasksSupported) notFound()
  const isDemo = site === DEMO_SITE
  const domain = isDemo ? null : (await repo.listDomains()).find(d => d.hostname === site)
  if (!isDemo && !domain) notFound()
  const name = domain?.displayName ?? 'Site mẫu'
  const canFix = isFixableSite(site)   // web đã cài gói nhận sửa đổi

  const sb = await createClient()
  const [me, scans, audit, overrides, autoSetting] = await Promise.all([
    getSessionProfile(), loadLatestScans(sb, site), loadAudit(sb, site),
    canFix ? loadApplied(sb, site).then(data => ({ data })) : Promise.resolve({ data: [] as AppliedRow[] }),
    isDemo ? sb.from('app_settings').select('value').eq('key', 'seo_auto_fix_demo').maybeSingle() : Promise.resolve({ data: null }),
  ])
  const isAdmin = me?.role === 'admin'
  const autoOn = !!(autoSetting.data?.value as { enabledAt?: string | null } | undefined)?.enabledAt
  const pages = audit.rows.map(r => r.page)
  const byUrl = new Map(pages.map(p => [p.url, p]))
  const issues = findIssues(pages, audit.siteChecks.get(site))
  const counts = countBySeverity(issues)
  // Bộ lọc "Sửa được" chỉ có ở web đã cài gói (thay đổi 016): gom các lỗi có nút Sửa hoặc ô nhập lên một chỗ.
  const fixables = isDemo ? [] : issues.filter(i => fixModeOf(site, i.code) !== null)
  const list = sev === 'fix' ? fixables : sev ? issues.filter(i => (sev === 'high') === (i.severity === 'high')) : issues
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
  // Mỗi (trang, trường) chỉ cần một ô áp dụng dù có nhiều lỗi cùng trường.
  const formShown = new Set<string>()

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

      {isDemo && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-card px-4 py-3 text-xs">
          <p className="min-w-0 flex-1 basis-72">
            <b className="text-[13px]">Tự sửa: <span className={autoOn ? 'text-ok' : 'text-muted'}>{autoOn ? 'đang bật' : 'đang tắt'}</span></b>
            <span className="block text-muted">Khi bật, mỗi lần quét hệ thống tự thêm canonical còn thiếu và thẻ chia sẻ. Các lỗi khác (noindex, canonical trỏ nơi khác…) vẫn chờ bạn bấm Sửa.</span>
          </p>
          {isAdmin && <AutoFixToggle on={autoOn} />}
        </div>
      )}

      {canFix && applied.length > 0 && (
        <Panel title="Đang áp dụng" sub={`${applied.length} sửa đổi · web đọc các giá trị này từ CRM`} action={isAdmin ? <RefreshAppliedButton site={site} /> : undefined}>
          <ul>{batches.map(([id, rows]) => (
            <li key={id} className="flex flex-wrap items-start gap-3 border-b border-line/60 px-4 py-2 text-xs last:border-0">
              <details className="min-w-0 flex-1 basis-64">
                <summary className="cursor-pointer"><span className="font-semibold">Đợt {rows.length} trang</span> <span className="rounded bg-line px-1.5 py-0.5 text-muted">{FIX_LABEL[rows[0].field] ?? rows[0].field}</span> <span className="text-muted">· {fmtDateTime(rows[0].applied_at)}</span></summary>
                <ul className="mt-1 space-y-1">{rows.map(o => (
                  <li key={o.id} className="flex items-center gap-2"><span className="min-w-0 flex-1 break-all">{o.path}</span>{isAdmin && <RevertButton id={o.id} />}</li>
                ))}</ul>
              </details>
              {isAdmin && <RevertBatchButton batch={id} count={rows.length} />}
            </li>
          ))}{singles.map(o => (
            <li key={o.id} className="flex flex-wrap items-center gap-3 border-b border-line/60 px-4 py-2 text-xs last:border-0">
              <span className="font-semibold">{o.path}</span><span className="rounded bg-line px-1.5 py-0.5 text-muted">{FIX_LABEL[o.field] ?? o.field}</span>
              {o.applied_by === null && <span className="rounded bg-accent/10 px-1.5 py-0.5 text-accent">tự sửa</span>}
              <span className="min-w-0 flex-1 basis-48">{o.field === 'title' || o.field === 'description' ? o.value : `Đã sửa (trước: ${o.original ?? 'không có'})`}</span>
              {isAdmin && <RevertButton id={o.id} />}
            </li>
          ))}</ul>
        </Panel>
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

      <div className="flex flex-wrap gap-2 text-xs">
        {([['', `Tất cả (${issues.length})`], ...(fixables.length || sev === 'fix' ? [['fix', `Sửa được (${fixables.length})`]] as const : []), ['high', `High (${counts.high})`], ['medium', `Medium (${counts.medium + counts.low})`]] as const).map(([v, l]) => (
          <Link key={v} href={v ? `/audit/${site}?sev=${v}` : `/audit/${site}`}
            className={`rounded-lg border px-3 py-1.5 ${sev === v ? 'border-accent bg-accent/15 font-semibold text-accent' : 'border-line text-muted hover:text-fg'}`}>{l}</Link>
        ))}
      </div>

      <Panel>
        {list.length === 0 ? (
          <p className="p-8 text-center text-sm text-muted">{pages.length ? 'Không có lỗi ở mức này.' : 'Chưa có dữ liệu. Bấm Quét.'}</p>
        ) : (
          <ul>
            {list.slice(0, SHOWN).map((i, n) => {
              const page = byUrl.get(i.url)!
              const brand = domain?.displayName ?? 'VEA Demo'
              const suggestion = i.field === 'title' ? suggestTitle(page, brand) : i.field === 'description' ? suggestDescription(page, brand) : null
              const key = `${i.path}|${i.field}`
              const showForm = canFix && isAdmin && i.field && !formShown.has(key)
              if (showForm) formShown.add(key)
              const fixField = fixFieldOf(i.code)
              const preview = canFix && isAdmin && fixField && !formShown.has(`${i.path}|${fixField}`) ? fixPreview(i, page.title) : null
              if (preview) formShown.add(`${i.path}|${fixField}`)
              return (
                <li key={n} className="border-b border-line/60 px-4 py-3 last:border-0">
                  <div className="flex flex-wrap items-start gap-3">
                    <span className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${SEV[i.severity].cls}`}>{SEV[i.severity].label}</span>
                    <div className="min-w-0 flex-1 basis-64">
                      <div className="text-sm font-semibold">{ISSUE_LABEL[i.code]} {criteriaOf(i.code).map(c => <span key={c} title="Liên quan tiêu chí trong checklist SEO" className="ml-0.5 rounded bg-line px-1.5 py-0.5 text-[10px] font-normal text-muted">{c}</span>)} <a href={i.url} target="_blank" rel="noopener noreferrer" className="ml-1 text-xs font-normal text-muted hover:text-accent">{i.path} ↗</a></div>
                      <p className="text-xs text-muted">{i.message}</p>
                      {i.current && <p className="mt-0.5 break-words text-xs">Hiện tại: <span className="text-muted">{i.current}</span></p>}
                      {!showForm && suggestion && <p className="mt-0.5 text-xs">Bản nháp đề xuất: <span className="text-ok">{suggestion}</span></p>}
                      {!suggestion && HOW_TO[i.code] && <p className="mt-0.5 text-xs">Cách sửa: <span className="text-muted">{HOW_TO[i.code]}</span></p>}
                    </div>
                    {TASKS_ENABLED && isAdmin && !isDemo && (
                      <Link href={`/tasks?new=1&host=${encodeURIComponent(site)}&issue=${i.code}&path=${encodeURIComponent(i.path)}`} className="rounded-lg border border-line px-2.5 py-1 text-xs hover:bg-line/50">Tạo việc</Link>
                    )}
                  </div>
                  {preview && <FixForm site={site} path={i.path} code={i.code} before={preview.before} after={preview.after} />}
                  {showForm && <ApplyForm key={`${key}|${i.current}`} site={site} path={i.path} field={i.field!} suggestion={suggestion!} original={i.field === 'title' ? page.title : page.description} />}
                </li>
              )
            })}
          </ul>
        )}
      </Panel>
      {list.length > SHOWN && <p className="text-xs text-muted">Đang hiện {SHOWN}/{list.length} lỗi, lọc theo mức để xem phần còn lại.</p>}
      <p className="text-xs text-muted">
        Bản đề xuất là nháp ghép từ nội dung của chính trang, cần người đọc lại. Ngưỡng độ dài là quy ước phổ biến, không phải quy định của Google.
        Công cụ đọc HTML máy chủ trả về, nội dung chỉ hiện bằng JavaScript sẽ không được tính.
        {!canFix && ' Web này cần sửa trực tiếp trong mã nguồn của web, sau đó bấm Quét lại.'}
      </p>
    </>
  )
}
