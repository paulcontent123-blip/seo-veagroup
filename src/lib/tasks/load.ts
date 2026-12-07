import { addDays } from '../dates'
import type { Repo } from '../repo/types'
import type { TaskRow } from '../types'
import { FINAL_DAYS, measureImpact, type Measurement } from './measure'

/** Đo hiệu quả cho mọi việc đã xong trong danh sách (mỗi domain một lần đọc GSC). */
export async function loadMeasurements(repo: Repo, tasks: TaskRow[]): Promise<Map<string, Measurement>> {
  const done = tasks.filter(t => t.status === 'done' && t.doneOn)
  const byHost = new Map<string, TaskRow[]>()
  for (const t of done) byHost.set(t.hostname, [...(byHost.get(t.hostname) ?? []), t])

  const end = repo.dataEnd()
  const out = new Map<string, Measurement>()
  await Promise.all([...byHost].map(async ([hostname, list]) => {
    const earliest = list.reduce((m, t) => (t.doneOn! < m ? t.doneOn! : m), list[0].doneOn!)
    const rows = await repo.gscDaily(addDays(earliest, -FINAL_DAYS), end, hostname)
    for (const t of list) out.set(t.id, measureImpact(rows, t.doneOn!, end))
  }))
  return out
}
