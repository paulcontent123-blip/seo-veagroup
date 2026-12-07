import Link from 'next/link'
import { notFound } from 'next/navigation'
import { TASKS_ENABLED } from '@/lib/features'
import { DueLabel, MeasurementView, TaskStatusBadge } from '@/components/tasks'
import { Panel } from '@/components/ui'
import { addDays } from '@/lib/dates'
import { fmtDate } from '@/lib/format'
import { summarize, inRange } from '@/lib/aggregate'
import { getRepo } from '@/lib/repo'
import { buildSeoActions } from '@/lib/rules/seo-actions'
import { HOW_TO, ISSUE_LABEL, type IssueCode } from '@/lib/seo/rules'
import { loadMeasurements } from '@/lib/tasks/load'
import { VERDICT_LABEL, type Measurement } from '@/lib/tasks/measure'
import { canTransition, isActive, TASK_STATUSES } from '@/lib/tasks/status'
import { getSessionProfile } from '@/lib/users/session'
import { CreateTaskForm, EditTaskForm } from './TaskForms'

type SP = Promise<Record<string, string | string[] | undefined>>
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? ''
const STATUS_TABS: [string, string][] = [['active', 'Đang làm'], ['done', 'Đã xong'], ['cancelled', 'Đã hủy'], ['all', 'Tất cả']]

function chip(m: Measurement | undefined) {
  if (!m) return <span className="text-muted">–</span>
  if (m.kind === 'final') return <span>{VERDICT_LABEL[m.verdict]}</span>
  if (m.kind === 'interim') return <span className="text-warn">Tạm: {VERDICT_LABEL[m.verdict]}</span>
  if (m.kind === 'insufficient') return <span className="text-muted">Chưa đủ dữ liệu</span>
  return <span className="text-muted">Đang đo</span>
}

export default async function TasksPage({ searchParams }: { searchParams: SP }) {
  if (!TASKS_ENABLED) notFound()
  const sp = await searchParams
  const repo = await getRepo()
  if (!repo.tasksSupported) {
    return (
      <>
        <h1 className="text-xl font-bold">Việc cần làm</h1>
        <p className="rounded-xl border border-dashed border-line p-8 text-center text-sm text-muted">
          Tính năng này lưu dữ liệu trong Supabase. Chế độ dev không có Supabase nên chưa dùng được.
        </p>
      </>
    )
  }
  const me = await getSessionProfile()
  const isAdmin = me?.role === 'admin' && me.status === 'active'
  const tab = one(sp.tab) === 'all' ? 'all' : 'mine'
  const statusTab = STATUS_TABS.find(([v]) => v === one(sp.status))?.[0] ?? 'active'
  const host = one(sp.host)
  const today = new Date().toISOString().slice(0, 10)

  const [tasks, members, domains] = await Promise.all([repo.tasks(), repo.members(), repo.listDomains()])
  const measurements = await loadMeasurements(repo, tasks)
  const rows = tasks.filter(t =>
    (tab === 'all' || t.assigneeId === me?.userId) &&
    (!host || t.hostname === host) &&
    (statusTab === 'all' || (statusTab === 'active' ? isActive(t.status) : t.status === statusTab)))
  const memberOpts = members.map(m => ({ id: m.id, label: m.email }))
  const href = (o: { tab?: string; status?: string }) => {
    const q = new URLSearchParams()
    const t = o.tab ?? tab, s = o.status ?? statusTab
    if (t !== 'mine') q.set('tab', t)
    if (s !== 'active') q.set('status', s)
    if (host) q.set('host', host)
    return q.size ? `/tasks?${q}` : '/tasks'
  }

  // Khung bên phải: xem/sửa một việc, hoặc tạo việc mới (điền sẵn từ cảnh báo hoặc gợi ý SEO).
  const selected = tasks.find(t => t.id === one(sp.task))
  let drawer: React.ReactNode = null
  if (selected) {
    const m = measurements.get(selected.id)
    drawer = (
      <>
        <div className="flex items-center gap-2"><TaskStatusBadge s={selected.status} /><span className="text-xs text-muted">{selected.displayName}</span></div>
        <h2 className="mt-2 text-base font-bold">{selected.title}</h2>
        {selected.description && <p className="mt-2 whitespace-pre-wrap text-sm text-muted">{selected.description}</p>}
        <p className="mt-3 text-xs text-muted">
          Nguồn: {selected.source === 'alert' ? 'cảnh báo' : selected.source === 'seo_action' ? 'gợi ý SEO' : 'tạo tay'}
          {selected.alertId && <> · <Link className="text-accent" href={`/domains/${selected.hostname}?alert=${selected.alertId}`}>xem cảnh báo</Link></>}
          {' · '}<Link className="text-accent" href={`/domains/${selected.hostname}`}>trang domain</Link>
        </p>
        {isAdmin ? (
          <div className="mt-4">
            <EditTaskForm
              key={selected.id + selected.status}
              task={selected} members={memberOpts}
              allowed={TASK_STATUSES.filter(s => canTransition(selected.status, s))} />
          </div>
        ) : (
          <p className="mt-4 text-xs text-muted">Người nhận: {selected.assigneeEmail ?? 'chưa giao'} · hạn <DueLabel status={selected.status} dueDate={selected.dueDate} today={today} />{selected.resultNote ? ` · Ghi chú: ${selected.resultNote}` : ''}</p>
        )}
        {m && selected.doneOn && <div className="mt-4"><MeasurementView m={m} mock={(await repo.sourceKind()) === 'mock'} doneOn={selected.doneOn} dataEnd={repo.dataEnd()} /></div>}
      </>
    )
  } else if (one(sp.new) && isAdmin) {
    const end = repo.dataEnd()
    const alertId = one(sp.alert)
    const alert = alertId ? await repo.alertById(alertId) : null
    const defHost = alert?.hostname ?? one(sp.host)
    let defaults = { hostname: defHost, title: '', description: '', source: 'manual', alertId: '', actionKey: '' }
    if (alert) {
      defaults = {
        hostname: alert.hostname, source: 'alert', alertId: alert.id, actionKey: '',
        title: `Xử lý cảnh báo ${alert.type}: ${alert.hostname}`.slice(0, 200),
        description: `${alert.message}${alert.periodStart && alert.periodEnd ? `\nKỳ: ${fmtDate(alert.periodStart)} đến ${fmtDate(alert.periodEnd)}` : ''}`,
      }
    } else if (one(sp.issue) in ISSUE_LABEL && defHost) {
      const code = one(sp.issue) as IssueCode
      const path = one(sp.path).slice(0, 300)
      defaults = {
        ...defaults, source: 'seo_action', actionKey: code,
        title: `${ISSUE_LABEL[code]}: ${defHost}${path}`.slice(0, 200),
        description: `Phát hiện bởi SEO Audit tại https://${defHost}${path}${HOW_TO[code] ? `
Cách sửa: ${HOW_TO[code]}` : ''}`,
      }
    } else if (one(sp.action) && defHost) {
      const cur = summarize(inRange(await repo.gscDaily(addDays(end, -27), end, defHost), addDays(end, -27), end))
      const a = buildSeoActions(defHost, cur).find(x => x.key === one(sp.action))
      if (a) defaults = { ...defaults, source: 'seo_action', actionKey: a.key, title: a.task.slice(0, 200), description: 'Gợi ý SEO tự động từ số liệu 28 ngày gần nhất.' }
    }
    drawer = (
      <>
        <h2 className="mb-3 text-base font-bold">Tạo việc mới</h2>
        <CreateTaskForm
          key={`${defaults.alertId}|${defaults.actionKey}|${defaults.hostname}`}
          domains={domains.map(d => ({ hostname: d.hostname, name: d.displayName }))} members={memberOpts} defaults={defaults} />
      </>
    )
  }

  return (
    <>
      {/* Khi khung bên phải mở, chừa lề để không che các cột bên phải của bảng (khung rộng 28rem). */}
      <div className={`space-y-4 ${drawer ? 'lg:pr-[29rem]' : ''}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold">Việc cần làm</h1>
        {isAdmin && <Link href="/tasks?new=1" className="rounded-lg bg-accent px-3 py-1.5 text-sm font-semibold text-white hover:opacity-90">+ Tạo việc</Link>}
      </div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        <div className="flex gap-1 rounded-lg border border-line p-0.5">
          {([['mine', 'Của tôi'], ['all', 'Tất cả']] as const).map(([v, l]) => (
            <Link key={v} href={href({ tab: v })} className={`rounded-md px-3 py-1 ${tab === v ? 'bg-accent/15 font-semibold text-accent' : 'text-muted hover:text-fg'}`}>{l}</Link>
          ))}
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          {STATUS_TABS.map(([v, l]) => (
            <Link key={v} href={href({ status: v })} className={`rounded-lg border px-3 py-1.5 ${statusTab === v ? 'border-accent bg-accent/15 font-semibold text-accent' : 'border-line text-muted hover:text-fg'}`}>{l}</Link>
          ))}
        </div>
        {host && <Link href={href({})} className="text-xs text-muted hover:text-fg">Bỏ lọc domain {host} ✕</Link>}
      </div>

      <Panel>
        {rows.length === 0 ? <p className="p-8 text-center text-sm text-muted">Không có việc nào.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-b border-line text-left text-[11px] uppercase tracking-wide text-muted">
                  <th className="px-4 py-2 font-semibold">Việc</th><th className="px-3 py-2 font-semibold">Domain</th>
                  <th className="px-3 py-2 font-semibold">Người nhận</th><th className="px-3 py-2 font-semibold">Hạn</th>
                  <th className="px-3 py-2 font-semibold">Trạng thái</th><th className="px-4 py-2 font-semibold">Kết quả đo</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(t => (
                  <tr key={t.id} className={`border-b border-line/60 last:border-0 ${selected?.id === t.id ? 'bg-accent/5' : ''}`}>
                    <td className="max-w-xs px-4 py-2"><Link href={`${href({})}${href({}).includes('?') ? '&' : '?'}task=${t.id}`} className="font-medium hover:text-accent">{t.title}</Link></td>
                    <td className="px-3 py-2"><Link href={`/domains/${t.hostname}`} className="text-muted hover:text-accent">{t.hostname}</Link></td>
                    <td className="px-3 py-2 text-muted">{t.assigneeEmail ?? 'Chưa giao'}</td>
                    <td className="px-3 py-2"><DueLabel status={t.status} dueDate={t.dueDate} today={today} /></td>
                    <td className="px-3 py-2"><TaskStatusBadge s={t.status} /></td>
                    <td className="px-4 py-2 text-xs">{t.status === 'done' ? chip(measurements.get(t.id)) : <span className="text-muted">–</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      <p className="text-xs text-muted">Kết quả đo là so sánh trước/sau theo domain, không chứng minh nhân quả.</p>
      </div>

      {drawer && (
        <aside className="fixed inset-y-0 right-0 z-40 w-full max-w-md overflow-y-auto border-l border-line bg-card p-5 shadow-2xl">
          <div className="mb-3 flex justify-end"><Link href={href({})} className="text-xs text-muted hover:text-fg">Đóng ✕</Link></div>
          {drawer}
        </aside>
      )}
    </>
  )
}
