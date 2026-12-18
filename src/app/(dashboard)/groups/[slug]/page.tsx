import { notFound } from 'next/navigation'
import { DomainTable } from '@/components/DomainTable'
import { Panel, PeriodPicker } from '@/components/ui'
import { loadAuditItems } from '@/lib/audit/load'
import { GROUPS } from '@/lib/catalog'
import { parsePeriod } from '@/lib/period'
import { getRepo } from '@/lib/repo'
import { createClient, supabaseConfigured } from '@/lib/supabase/server'
import { loadDomainRows } from '@/lib/views'

type SP = Promise<Record<string, string | string[] | undefined>>

export default async function GroupPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: SP }) {
  const { slug } = await params // Next 15: params là Promise
  const group = GROUPS.find(g => g.slug === slug)
  if (!group) notFound()
  const repo = await getRepo()
  const period = parsePeriod(await searchParams, repo.dataEnd())
  const [all, issues] = await Promise.all([
    loadDomainRows(repo, period),
    loadAuditItems(repo, supabaseConfigured() ? await createClient() : null),
  ])
  const rows = all.filter(r => r.domain.groupSlug === slug)

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-bold">{group.name} <span className="text-sm font-normal text-muted">({rows.length} domain)</span></h1>
        <PeriodPicker base={`/groups/${slug}`} range={period.range} from={period.from} to={period.to} />
      </div>
      <Panel><DomainTable rows={rows} grouped issues={issues} /></Panel>
    </>
  )
}
