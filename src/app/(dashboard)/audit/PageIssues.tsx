import Link from 'next/link'
import { TASKS_ENABLED } from '@/lib/features'
import { GUIDE } from '@/lib/seo/guide'
import type { PageData } from '@/lib/seo/parse'
import { HOW_TO, ISSUE_LABEL, type Issue } from '@/lib/seo/rules'
import { FIX_WAY_HELP, FIX_WAY_SHORT, fixWayOf, type FixWay } from '@/lib/seo/tracking'
import { ApplyForm, FixForm } from './forms'
import { issueAction } from './issue-action'
import { WAY_CHIP } from './way-style'

const WAYS: FixWay[] = [1, 2, 3]

/** Mọi lỗi của một trang, chia theo ba cách sửa, kèm nút sửa và hướng dẫn (thay đổi 032). */
export function PageIssues({ site, page, issues, brand, canFix, isAdmin, isDemo }: { site: string; page: PageData; issues: Issue[]; brand: string; canFix: boolean; isAdmin: boolean; isDemo: boolean }) {
  const shown = new Set<string>()
  return (
    <div className="divide-y divide-line">
      {WAYS.map(w => ({ w, own: issues.filter(i => fixWayOf(i.code) === w) })).filter(x => x.own.length > 0).map(({ w, own }) => (
        <section key={w} className="px-4 py-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${WAY_CHIP[w]}`} title={FIX_WAY_HELP[w]}>Cách {w} · {FIX_WAY_SHORT[w]}</span>
            <span className="text-muted">{own.length} lỗi{w !== 3 && !canFix ? ' · web chưa cài gói nhận sửa đổi nên hiện phải làm tay' : ''}</span>
          </div>
          <ul className="mt-2 divide-y divide-line/60">
            {own.map(i => {
              const { suggestion, form, preview } = issueAction(i, page, { brand, canEdit: canFix && isAdmin, shown })
              const guide = GUIDE[i.code]
              return (
                <li key={`${i.code}|${i.message}`} className="py-3 first:pt-1">
                  <div className="flex flex-wrap items-start gap-3">
                    <div className="min-w-0 flex-1 basis-64">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <b>{ISSUE_LABEL[i.code]}</b>
                        <span className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${i.severity === 'high' ? 'bg-bad/15 text-bad' : 'bg-warn/15 text-warn'}`}>{i.severity === 'high' ? 'High' : 'Medium'}</span>
                      </div>
                      <p className="text-xs text-muted">{i.message}</p>
                      {i.current && <p className="mt-0.5 break-words text-xs">Hiện tại: <span className="text-muted">{i.current}</span></p>}
                      {!form && suggestion && <p className="mt-0.5 text-xs">Bản nháp đề xuất: <span className="text-ok">{suggestion}</span></p>}
                    </div>
                    {TASKS_ENABLED && isAdmin && !isDemo && (
                      <Link href={`/tasks?new=1&host=${encodeURIComponent(site)}&issue=${i.code}&path=${encodeURIComponent(i.path)}`} className="rounded-lg border border-line px-2.5 py-1 text-xs hover:bg-line/50">Tạo việc</Link>
                    )}
                  </div>
                  {preview && <FixForm site={site} path={i.path} code={i.code} before={preview.before} after={preview.after} />}
                  {form && <ApplyForm key={`${form.field}|${i.current}`} site={site} path={i.path} {...form} />}
                  <details className="mt-2 text-xs">
                    <summary className="cursor-pointer text-accent">Cách sửa từng bước</summary>
                    <div className="mt-1 space-y-2 rounded-lg bg-line/20 px-3 py-2">
                      {guide ? <>
                        <p>{guide.why}</p>
                        <ol className="list-decimal space-y-1 pl-5">{guide.steps.map((s, n) => <li key={n}>{s}</li>)}</ol>
                        <p><b className="text-ok">Xong khi:</b> {guide.verify}</p>
                      </> : <p>{HOW_TO[i.code] ?? 'Sửa theo thông báo ở trên.'}</p>}
                      <p><Link href={`/audit/${site}/${i.code}`} className="text-accent hover:underline">Các trang khác cùng lỗi này →</Link></p>
                    </div>
                  </details>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}
