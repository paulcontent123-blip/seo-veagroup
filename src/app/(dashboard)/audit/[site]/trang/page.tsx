import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { Panel } from '@/components/ui'
import { fmtDateTime } from '@/lib/format'
import { getRepo } from '@/lib/repo'
import { loadApplied } from '@/lib/seo/applied'
import { beforeAfter, findPage, readablePath } from '@/lib/seo/by-page'
import { FIX_LABEL, isFixableSite } from '@/lib/seo/fixes'
import type { PageData } from '@/lib/seo/parse'
import { DESC_MAX, DESC_MIN, findIssues, ISSUE_LABEL, SITE_CODES, TITLE_MAX, TITLE_MIN, type Issue, type IssueCode } from '@/lib/seo/rules'
import { DEMO_SITE, loadAudit, loadLatestScans } from '@/lib/seo/store'
import { summarize } from '@/lib/seo/tracking'
import { loadTracking } from '@/lib/seo/tracking-io'
import { createClient } from '@/lib/supabase/server'
import { getSessionProfile } from '@/lib/users/session'
import { PageIssues } from '../../PageIssues'
import { RevertButton, ScanButton } from '../../forms'

export const maxDuration = 120   // nút Sửa trên trang này có thể chạy cả một lượt Tự sửa (thay đổi 028)

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n).trimEnd()}…` : s)

/** Các thẻ SEO của trang. Đạt hay chưa lấy từ chính danh sách lỗi, để không có hai nơi cùng quyết định ngưỡng. */
function tagsOf(p: PageData, issues: Issue[]) {
  const row = (label: string, value: string | null, codes: IssueCode[], note?: string) => ({ label, value, note, bad: issues.some(i => codes.includes(i.code)) })
  return [
    row('Mã trạng thái', p.status === null ? null : String(p.status), ['http_error', 'server_error']),
    row('Tiêu đề', p.title, ['title_missing', 'title_length', 'title_duplicate'], p.title ? `${p.title.length} ký tự, nên ${TITLE_MIN}–${TITLE_MAX}` : undefined),
    row('Mô tả', p.description, ['desc_missing', 'desc_length', 'desc_duplicate'], p.description ? `${p.description.length} ký tự, nên ${DESC_MIN}–${DESC_MAX}` : undefined),
    row('H1', p.h1.join(' | ') || null, ['h1_missing', 'h1_multiple', 'h1_length'], p.h1.length > 1 ? `${p.h1.length} thẻ` : undefined),
    row('Canonical', p.canonical, ['canonical_missing', 'canonical_other_host', 'canonical_not_self', 'canonical_not_https', 'canonical_multiple', 'canonical_target_bad', 'canonical_pagination', 'canonical_to_home']),
    row('Cho Google lập chỉ mục', p.robots ?? 'Có (không khai báo gì thêm)', ['noindex', 'snippet_blocked', 'robots_meta_multiple']),
    row('Thẻ chia sẻ', [p.ogTitle && 'tiêu đề', p.hasOgImage && 'ảnh'].filter(Boolean).join(', ') || null, ['og_missing']),
    row('Dữ liệu cấu trúc', p.jsonld.join(', ') || null, ['jsonld_missing', 'home_schema']),
    row('Ảnh', p.images === 0 ? 'Không có ảnh trong HTML' : p.imagesNoAlt ? `${p.imagesNoAlt}/${p.images} ảnh thiếu alt` : `${p.images} ảnh, đủ alt`, ['img_alt', 'image_name', 'article_images']),
  ]
}

/** Trang chi tiết của MỘT trang web: thẻ SEO, mọi lỗi, cách sửa, những gì đã sửa (thay đổi 032, bước 1). */
export default async function PageDetail({ params, searchParams }: { params: Promise<{ site: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const site = decodeURIComponent((await params).site)
  const raw = (await searchParams).path
  const path = Array.isArray(raw) ? raw[0] : raw

  const repo = await getRepo()
  if (!repo.tasksSupported) notFound()
  const isDemo = site === DEMO_SITE
  const domain = isDemo ? null : (await repo.listDomains()).find(d => d.hostname === site)
  if (!isDemo && !domain) notFound()
  if (!path) redirect(`/audit/${site}?view=trang`)
  const name = domain?.displayName ?? 'Site mẫu'
  const canFix = isFixableSite(site)

  const sb = await createClient()
  const [me, scans, audit, tracking, applied] = await Promise.all([
    getSessionProfile(), loadLatestScans(sb, site), loadAudit(sb, site), loadTracking(sb, site), canFix ? loadApplied(sb, site) : Promise.resolve([]),
  ])
  const isAdmin = me?.role === 'admin'
  const scan = scans.get(site)
  const pages = audit.rows.map(r => r.page)
  const page = findPage(pages, path)
  const key = page?.path ?? path
  const all = findIssues(pages, audit.siteChecks.get(site))
  const issues = all.filter(i => i.path === key && !SITE_CODES.has(i.code))
  const common = all.filter(i => SITE_CODES.has(i.code)).length
  const track = (tracking ?? []).filter(r => r.path === key && !SITE_CODES.has(r.code as IssueCode))
  const prog = summarize(track)
  const fixed = track.filter(r => r.status === 'fixed').sort((a, b) => (b.fixedAt ?? '').localeCompare(a.fixedAt ?? ''))
  const edits = applied.filter(o => o.path === key)

  return (
    <>
      <Link href={`/audit/${site}?view=trang`} className="text-xs text-muted hover:text-fg">← Các trang của {name}</Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="break-all text-lg font-bold">{readablePath(key)}</h1>
          <p className="text-xs text-muted">
            {name}{scan && ` · quét lúc ${fmtDateTime(scan.startedAt)}`}
            {page && <> · <a href={page.url} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">Mở trang thật ↗</a></>}
          </p>
        </div>
        {isAdmin && <ScanButton site={site} label="Quét lại web" strong />}
      </div>

      {!page && (
        <p className="rounded-lg border border-warn/40 bg-warn/10 px-4 py-3 text-sm">Trang này không có trong lần quét gần nhất (mỗi web quét tối đa 20 trang). Kiểm lại đường dẫn, hoặc quay về danh sách các trang.</p>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          {page && (
            <Panel title={`Lỗi cần sửa (${issues.length})`} sub={track.length ? `Đã sửa ${prog.fixed}/${prog.fixed + prog.open} lỗi của trang này từ khi theo dõi` : undefined}>
              {issues.length === 0 ? <p className="p-6 text-center text-sm text-ok">Trang này không còn lỗi nào ở lần quét gần nhất.</p>
                : <PageIssues site={site} page={page} issues={issues} brand={domain?.displayName ?? 'VEA Demo'} canFix={canFix} isAdmin={isAdmin} isDemo={isDemo} />}
            </Panel>
          )}
          {page && common > 0 && <p className="text-xs text-muted">Web còn {common} lỗi chung (robots.txt, chứng chỉ, chuyển hướng) không thuộc riêng trang nào. <Link href={`/audit/${site}?view=trang`} className="text-accent hover:underline">Xem ở danh sách trang</Link></p>}

          {edits.length > 0 && (
            <Panel title={`Sửa đổi đang áp dụng (${edits.length})`} sub="Web đang đọc các giá trị này từ dashboard">
              <ul className="divide-y divide-line/60">{edits.map(o => {
                const { before, after } = beforeAfter(o)
                return (
                  <li key={o.id} className="space-y-2 px-4 py-3 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <b className="text-sm first-letter:uppercase">{FIX_LABEL[o.field] ?? o.field}</b>
                      <span className="text-muted">{fmtDateTime(o.applied_at)} · {o.applied_by === null ? 'hệ thống tự sửa' : 'người bấm sửa'}</span>
                      {isAdmin && <span className="ml-auto"><RevertButton id={o.id} /></span>}
                    </div>
                    <div className="grid gap-2 md:grid-cols-2">
                      <div><div className="mb-1 font-semibold text-muted">Trước</div><div className="break-words rounded-md bg-line/40 p-2">{before}</div></div>
                      <div><div className="mb-1 font-semibold text-muted">Sau</div><div className="break-words rounded-md bg-ok/10 p-2">{after}</div></div>
                    </div>
                  </li>
                )
              })}</ul>
            </Panel>
          )}

          {fixed.length > 0 && (
            <Panel title={`Lỗi đã hết (${fixed.length})`} sub="Quét lại không còn thấy lỗi">
              <ul className="space-y-1 px-4 py-3 text-xs">{fixed.map(r => (
                <li key={`${r.code}|${r.url}`}><b>{ISSUE_LABEL[r.code as IssueCode] ?? r.code}</b> <span className="text-muted">· {r.fixedAt ? fmtDateTime(r.fixedAt) : ''}</span>{' '}
                  <span className={`rounded px-1.5 py-0.5 ${r.fixedVia === 'dashboard' ? 'bg-accent/10 text-accent' : 'bg-line text-muted'}`}>{r.fixedVia === 'dashboard' ? 'sửa bằng dashboard' : 'sửa ngoài dashboard'}</span></li>
              ))}</ul>
            </Panel>
          )}
        </div>

        {page && (
          <div className="space-y-4">
            <Panel title="Xem thử trên Google" sub="Mô phỏng; Google có thể tự viết lại">
              <div className="px-4 py-3">
                <div className="truncate text-[11px] text-muted">{readablePath(page.url)}</div>
                <div className="text-base leading-snug text-accent">{page.title ? cut(page.title, TITLE_MAX) : '(chưa có tiêu đề)'}</div>
                <p className="text-xs text-muted">{page.description ? cut(page.description, DESC_MAX) : '(chưa có mô tả, Google sẽ tự trích một đoạn)'}</p>
              </div>
            </Panel>
            <Panel title="Thẻ SEO hiện tại">
              {page.error || page.status === null || page.status >= 400
                ? <p className="px-4 py-3 text-xs text-bad">Không đọc được trang{page.status ? ` (mã ${page.status})` : ''}{page.error ? `: ${page.error}` : ''}.</p>
                : <dl className="divide-y divide-line/60 text-xs">{tagsOf(page, issues).map(t => (
                  <div key={t.label} className="px-4 py-2">
                    <dt className="flex items-center justify-between gap-2 font-semibold">{t.label}<span className={t.bad ? 'text-warn' : 'text-ok'}>{t.bad ? 'Cần sửa' : 'Đạt'}</span></dt>
                    <dd className="break-words text-muted">{t.value ?? '(không có)'}{t.note && <span className="block text-[11px] text-faint">{t.note}</span>}</dd>
                  </div>
                ))}</dl>}
            </Panel>
            <Panel title="Google và tốc độ">
              <dl className="space-y-2 px-4 py-3 text-xs">
                <div><dt className="font-semibold">Index, từ khóa, click của trang</dt><dd className="text-muted">Chưa có dữ liệu. Sẽ lấy từ Search Console ở bước sau.</dd></div>
                <div><dt className="font-semibold">Tốc độ tải trang</dt><dd className="text-muted">Chưa đo. Cần khóa Google PageSpeed.</dd></div>
              </dl>
            </Panel>
          </div>
        )}
      </div>
    </>
  )
}
