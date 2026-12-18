import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Panel } from '@/components/ui'
import { TASKS_ENABLED } from '@/lib/features'
import { getRepo } from '@/lib/repo'
import { criteriaOf } from '@/lib/seo/catalog'
import { FIX_LABEL, fixFieldOf, fixModeOf, fixPreview, isFixableSite } from '@/lib/seo/fixes'
import { countBySeverity, findIssues, HOW_TO, ISSUE_LABEL, type IssueSeverity } from '@/lib/seo/rules'
import { DEMO_SITE, loadAudit, loadLatestScans } from '@/lib/seo/store'
import { suggestDescription, suggestTitle } from '@/lib/seo/suggest'
import { createClient } from '@/lib/supabase/server'
import { getSessionProfile } from '@/lib/users/session'
import { ApplyForm, AutoFixToggle, CheckInstallButton, FixForm, RevertButton, ScanButton } from '../forms'
import { fmtDateTime } from '@/lib/format'

export const maxDuration = 60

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
    canFix ? sb.from('seo_overrides').select('id, path, field, value, original, applied_at, applied_by').eq('site', site).eq('status', 'applied').order('applied_at', { ascending: false }) : Promise.resolve({ data: [] }),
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
  const applied = (overrides.data ?? []) as { id: string; path: string; field: string; value: string; original: string | null; applied_by: string | null }[]
  // Mỗi (trang, trường) chỉ cần một ô áp dụng dù có nhiều lỗi cùng trường.
  const formShown = new Set<string>()

  return (
    <>
      <Link href="/audit?kind=seo" className="text-xs text-muted hover:text-fg">← Audit</Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">{name}</h1>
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
        <Panel title="Đang áp dụng" sub="Web đọc các giá trị này từ CRM">
          <ul>{applied.map(o => (
            <li key={o.id} className="flex flex-wrap items-center gap-3 border-b border-line/60 px-4 py-2 text-xs last:border-0">
              <span className="font-semibold">{o.path}</span><span className="rounded bg-line px-1.5 py-0.5 text-muted">{FIX_LABEL[o.field] ?? o.field}</span>
              {o.applied_by === null && <span className="rounded bg-accent/10 px-1.5 py-0.5 text-accent">tự sửa</span>}
              <span className="min-w-0 flex-1 basis-48">{o.field === 'title' || o.field === 'description' ? o.value : `Đã sửa (trước: ${o.original ?? 'không có'})`}</span>
              {isAdmin && <RevertButton id={o.id} />}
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
