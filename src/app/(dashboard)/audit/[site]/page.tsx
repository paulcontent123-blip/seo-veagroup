import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Panel } from '@/components/ui'
import { TASKS_ENABLED } from '@/lib/features'
import { getRepo } from '@/lib/repo'
import { criteriaOf } from '@/lib/seo/catalog'
import { countBySeverity, findIssues, HOW_TO, ISSUE_LABEL, type IssueSeverity } from '@/lib/seo/rules'
import { DEMO_SITE, loadAudit, loadLatestScans } from '@/lib/seo/store'
import { suggestDescription, suggestTitle } from '@/lib/seo/suggest'
import { createClient } from '@/lib/supabase/server'
import { getSessionProfile } from '@/lib/users/session'
import { ApplyForm, RevertButton, ScanButton } from '../forms'
import { fmtDateTime } from '@/lib/format'

export const maxDuration = 60

type SP = Promise<Record<string, string | string[] | undefined>>
const SEV: Record<IssueSeverity, { label: string; cls: string }> = {
  high: { label: 'Cao', cls: 'bg-bad/15 text-bad' },
  medium: { label: 'Vừa', cls: 'bg-warn/15 text-warn' },
  low: { label: 'Thấp', cls: 'bg-line text-muted' },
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

  const sb = await createClient()
  const [me, scans, audit, overrides] = await Promise.all([
    getSessionProfile(), loadLatestScans(sb), loadAudit(sb, site),
    isDemo ? sb.from('seo_overrides').select('id, path, field, value, original, applied_at').eq('status', 'applied').order('applied_at', { ascending: false }) : Promise.resolve({ data: [] }),
  ])
  const isAdmin = me?.role === 'admin'
  const pages = audit.rows.map(r => r.page)
  const byUrl = new Map(pages.map(p => [p.url, p]))
  const issues = findIssues(pages, audit.siteChecks.get(site))
  const counts = countBySeverity(issues)
  const list = sev ? issues.filter(i => i.severity === sev) : issues
  const scan = scans.get(site)
  const applied = (overrides.data ?? []) as { id: string; path: string; field: string; value: string; original: string | null }[]
  // Mỗi (trang, trường) chỉ cần một ô áp dụng dù có nhiều lỗi cùng trường.
  const formShown = new Set<string>()

  return (
    <>
      <Link href="/audit" className="text-xs text-muted hover:text-fg">← SEO Audit</Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">{name}</h1>
          <p className="text-xs text-muted">
            {scan ? `Quét lúc ${fmtDateTime(scan.startedAt)} · ${pages.length} trang` : 'Chưa quét lần nào'}
            {isDemo && <> · <a href="/demo-site" target="_blank" rel="noopener noreferrer" className="text-accent">Mở site mẫu ↗</a></>}
          </p>
        </div>
        {isAdmin && <ScanButton site={site} label={scan ? 'Quét lại' : 'Quét ngay'} strong />}
      </div>

      {scan?.status === 'failed' && <p className="rounded-lg border border-bad/30 bg-bad/10 px-4 py-2 text-sm text-bad">Lần quét gần nhất thất bại: {scan.error}</p>}
      {scan && scan.notes.length > 0 && <p className="text-xs text-muted">Ghi chú khi quét: {scan.notes.join(' · ')}</p>}

      {isDemo && applied.length > 0 && (
        <Panel title="Đang áp dụng" sub="Web đọc các giá trị này từ CRM">
          <ul>{applied.map(o => (
            <li key={o.id} className="flex flex-wrap items-center gap-3 border-b border-line/60 px-4 py-2 text-xs last:border-0">
              <span className="font-semibold">{o.path}</span><span className="rounded bg-line px-1.5 py-0.5 text-muted">{o.field === 'title' ? 'tiêu đề' : 'mô tả'}</span>
              <span className="min-w-0 flex-1 basis-48">{o.value}</span>
              {isAdmin && <RevertButton id={o.id} />}
            </li>
          ))}</ul>
        </Panel>
      )}

      <div className="flex flex-wrap gap-2 text-xs">
        {([['', `Tất cả (${issues.length})`], ['high', `Cao (${counts.high})`], ['medium', `Vừa (${counts.medium})`], ['low', `Thấp (${counts.low})`]] as const).map(([v, l]) => (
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
              const showForm = isDemo && isAdmin && i.field && !formShown.has(key)
              if (showForm) formShown.add(key)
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
                    {isAdmin && !isDemo && (
                      <div className="flex items-center gap-2">
                        {TASKS_ENABLED && <Link href={`/tasks?new=1&host=${encodeURIComponent(site)}&issue=${i.code}&path=${encodeURIComponent(i.path)}`} className="rounded-lg border border-line px-2.5 py-1 text-xs hover:bg-line/50">Tạo việc</Link>}
                        {i.field && <button disabled title="Cần cài module đọc nội dung từ CRM vào web này (bước thí điểm)" className="rounded-lg border border-line px-2.5 py-1 text-xs opacity-40">Áp dụng</button>}
                      </div>
                    )}
                  </div>
                  {showForm && <ApplyForm key={`${key}|${i.current}`} path={i.path} field={i.field!} suggestion={suggestion!} original={i.field === 'title' ? page.title : page.description} />}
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
        {!isDemo && ' Nút Áp dụng bị tắt vì web này chưa cài module đọc nội dung từ CRM.'}
      </p>
    </>
  )
}
