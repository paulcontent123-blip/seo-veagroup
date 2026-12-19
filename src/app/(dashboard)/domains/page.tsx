import { DomainTable } from '@/components/DomainTable'
import { Panel, PeriodPicker } from '@/components/ui'
import { loadAuditItems } from '@/lib/audit/load'
import { GROUPS } from '@/lib/catalog'
import { parsePeriod } from '@/lib/period'
import { getRepo } from '@/lib/repo'
import { createClient, supabaseConfigured } from '@/lib/supabase/server'
import { loadDomainRows } from '@/lib/views'
import { perfPage } from '@/lib/perf'

type SP = Promise<Record<string, string | string[] | undefined>>

async function DomainsPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams
  const repo = await getRepo()
  const period = parsePeriod(sp, repo.dataEnd())
  const q = (typeof sp.q === 'string' ? sp.q : '').trim().toLowerCase()
  const group = typeof sp.group === 'string' ? sp.group : ''

  const [all, issues] = await Promise.all([
    loadDomainRows(repo, period),
    loadAuditItems(repo, supabaseConfigured() ? await createClient() : null),
  ])
  let rows = all
  if (q) rows = rows.filter(r => r.domain.hostname.includes(q) || r.domain.displayName.toLowerCase().includes(q))
  if (group) rows = rows.filter(r => r.domain.groupSlug === group)

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-bold">Tất cả domain <span className="text-sm font-normal text-muted">({rows.length})</span></h1>
        <PeriodPicker base="/domains" range={period.range} from={period.from} to={period.to}
          extra={{ ...(q ? { q } : {}), ...(group ? { group } : {}) }} />
      </div>
      <form className="flex flex-wrap gap-2" action="/domains">
        {/* Giữ kỳ đang xem: khoảng ngày riêng gửi lại from/to, không thì gửi range. */}
        {period.range === 'custom'
          ? <><input type="hidden" name="from" value={period.from} /><input type="hidden" name="to" value={period.to} /></>
          : <input type="hidden" name="range" value={period.range} />}
        <input name="q" defaultValue={q} placeholder="Tìm domain…" type="search"
          className="min-w-52 flex-1 rounded-lg border border-line bg-bg2 px-3 py-2 text-sm" />
        <select name="group" defaultValue={group} className="rounded-lg border border-line bg-bg2 px-3 py-2 text-sm">
          <option value="">Tất cả nhóm</option>
          {GROUPS.map(g => <option key={g.slug} value={g.slug}>{g.name}</option>)}
        </select>
        <button className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white">Lọc</button>
      </form>
      <Panel><DomainTable rows={rows} grouped issues={issues} /></Panel>
    </>
  )
}

export default perfPage('domains', DomainsPage)
