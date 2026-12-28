import Link from 'next/link'
import { TASKS_ENABLED } from '@/lib/features'
import { pageHref, readablePath } from '@/lib/seo/by-page'
import type { PageData } from '@/lib/seo/parse'
import type { Issue } from '@/lib/seo/rules'
import { ApplyForm, FixForm } from './forms'
import { issueAction } from './issue-action'

/** Danh sách các trang bị một loại lỗi, kèm ô nhập và nút sửa (dùng ở trang chi tiết loại lỗi). */
export function IssueRows({ site, issues, pages, brand, canFix, isAdmin, isDemo }: {
  site: string; issues: Issue[]; pages: Map<string, PageData>; brand: string; canFix: boolean; isAdmin: boolean; isDemo: boolean
}) {
  // Mỗi (trang, trường) chỉ cần một ô áp dụng dù có nhiều lỗi cùng trường.
  const formShown = new Set<string>()
  return (
    <ul>
      {issues.map((i, n) => {
        const page = pages.get(i.url)
        const { suggestion, form, preview } = issueAction(i, page, { brand, canEdit: canFix && isAdmin, shown: formShown })
        return (
          <li key={n} className="border-t border-line/60 px-4 py-3 first:border-0">
            <div className="flex flex-wrap items-start gap-3">
              <div className="min-w-0 flex-1 basis-64">
                {page
                  ? <Link href={pageHref(site, i.path)} title="Xem mọi lỗi của trang này" className="break-all text-sm font-semibold hover:text-accent">{readablePath(i.path)}</Link>
                  : <span className="break-all text-sm font-semibold">{readablePath(i.path)}</span>}
                <a href={i.url} target="_blank" rel="noopener noreferrer" className="ml-2 whitespace-nowrap text-xs text-muted hover:text-accent">Mở trang ↗</a>
                <p className="text-xs text-muted">{i.message}</p>
                {i.current && <p className="mt-0.5 break-words text-xs">Hiện tại: <span className="text-muted">{i.current}</span></p>}
                {!form && suggestion && <p className="mt-0.5 text-xs">Bản nháp đề xuất: <span className="text-ok">{suggestion}</span></p>}
              </div>
              {TASKS_ENABLED && isAdmin && !isDemo && (
                <Link href={`/tasks?new=1&host=${encodeURIComponent(site)}&issue=${i.code}&path=${encodeURIComponent(i.path)}`} className="rounded-lg border border-line px-2.5 py-1 text-xs hover:bg-line/50">Tạo việc</Link>
              )}
            </div>
            {preview && <FixForm site={site} path={i.path} code={i.code} before={preview.before} after={preview.after} />}
            {form && <ApplyForm key={`${i.path}|${form.field}|${i.current}`} site={site} path={i.path} {...form} />}
          </li>
        )
      })}
    </ul>
  )
}
