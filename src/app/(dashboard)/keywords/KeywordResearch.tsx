'use client'
import { useRouter } from 'next/navigation'
import { useMemo, useState, useTransition } from 'react'
import { toast } from '@/components/toast'
import { estimateCredits } from '@/lib/kwp/cost'
import { LIMITS, MAX_IDEA_SEEDS, MAX_VOLUME_KEYWORDS, parseKeywords } from '@/lib/kwp/guard'
import type { RunSummary } from '@/lib/kwp/store'
import type { KwpKind, KwpRow } from '@/lib/kwp/types'
import { toCsv } from '@/lib/settings/csv'
import { openKwpRun, runKeywordResearch } from './kwp-actions'

const box = 'rounded-lg border border-line bg-bg px-3 py-2 text-[13px] outline-none focus:border-accent'
const vi = (n: number) => n.toLocaleString('vi-VN')

interface Shown { rows: KwpRow[]; kind: KwpKind; cached: boolean; createdAt: string; credits: number }

function Trend({ values }: { values: number[] }) {
  if (!values.length) return <span className="text-faint">–</span>
  const max = Math.max(...values, 1)
  const w = 5
  return (
    <svg width={values.length * (w + 1)} height={18} role="img" aria-label={`Xu hướng ${values.length} tháng: ${values.join(', ')}`}>
      {values.map((v, i) => <rect key={i} x={i * (w + 1)} y={18 - Math.max(1, (v / max) * 18)} width={w} height={Math.max(1, (v / max) * 18)} className="fill-accent/70" />)}
    </svg>
  )
}

const cpc = (r: KwpRow) => (r.minCpc === null && r.maxCpc === null ? '–' : `${vi(Math.round(r.minCpc ?? 0))}–${vi(Math.round(r.maxCpc ?? 0))} ₫`)

export function KeywordResearch({ connected, isAdmin, dailyLimit, usedToday, runs }: {
  connected: boolean; isAdmin: boolean; dailyLimit: number; usedToday: number; runs: RunSummary[]
}) {
  const router = useRouter()
  const [kind, setKind] = useState<KwpKind>('ideas')
  const [text, setText] = useState('')
  const [site, setSite] = useState('')
  const [limit, setLimit] = useState<number>(50)
  const [shown, setShown] = useState<Shown | null>(null)
  const [remaining, setRemaining] = useState<number | null>(null)
  const [pending, start] = useTransition()

  const count = useMemo(() => parseKeywords(text).length, [text])
  const left = remaining ?? Math.max(0, dailyLimit - usedToday)
  const cost = estimateCredits(kind, count)
  const max = kind === 'ideas' ? MAX_IDEA_SEEDS : MAX_VOLUME_KEYWORDS
  const empty = kind === 'ideas' ? count === 0 && !site.trim() : count === 0
  const reason = !connected ? 'Chưa kết nối' : !isAdmin ? 'Chỉ Admin được chạy' : count > max ? `Tối đa ${max} từ khóa` : empty ? 'Nhập từ khóa' : cost > left ? `Vượt giới hạn ngày (cần ${cost}, còn ${left})` : null

  const run = () => start(async () => {
    let res: Awaited<ReturnType<typeof runKeywordResearch>>
    try { res = await runKeywordResearch({ kind, text, limit, targetSite: site }) } catch { toast('Không thực hiện được. Kiểm tra kết nối rồi thử lại.', 'error'); return }
    if (!res.ok) { toast(res.error, 'error'); return }
    setShown({ rows: res.rows, kind, cached: res.cached, createdAt: res.createdAt, credits: res.credits })
    setRemaining(res.remainingToday)
    router.refresh()
  })

  const open = (id: string) => start(async () => {
    const r = await openKwpRun(id)
    if ('error' in r) { toast(r.error, 'error'); return }
    setShown({ rows: r.rows, kind: r.kind, cached: true, createdAt: r.createdAt, credits: 0 })
  })

  const copyCsv = async () => {
    if (!shown) return
    const csv = toCsv(['Từ khóa', 'Volume/tháng', 'Xu hướng 12 tháng', 'CPC thấp (VND)', 'CPC cao (VND)', 'Cạnh tranh', 'Độ khó'],
      shown.rows.map(r => [r.keyword, r.volume, r.trend.join(' '), r.minCpc, r.maxCpc, r.competition, r.difficulty]))
    try { await navigator.clipboard.writeText(csv); toast('Đã sao chép CSV') } catch { toast('Trình duyệt không cho sao chép. Hãy cấp quyền clipboard.', 'error') }
  }

  const when = (s: string) => new Date(s).toLocaleString('vi-VN')

  return (
    <div className="p-4">
      {!connected && (
        <p className="mb-3 text-xs text-muted">Chưa kết nối keywordplanner.vn. {isAdmin ? 'Vào Settings → Keyword Planner API để lưu API key.' : 'Liên hệ Admin để kết nối.'}</p>
      )}
      {connected && !isAdmin && <p className="mb-3 text-xs text-muted">Chỉ Admin được chạy tìm kiếm mới (mỗi lần tốn credit). Bạn xem lại được các lần tìm gần đây bên dưới.</p>}

      <div className="mb-2 flex flex-wrap gap-2">
        <label className="sr-only" htmlFor="kwp-text">Từ khóa</label>
        <textarea id="kwp-text" rows={3} value={text} onChange={e => setText(e.target.value)} disabled={!connected || !isAdmin}
          placeholder={kind === 'ideas' ? `Từ khóa gốc, mỗi dòng một từ (tối đa ${MAX_IDEA_SEEDS})` : `Danh sách từ khóa, mỗi dòng một từ (tối đa ${MAX_VOLUME_KEYWORDS})`}
          className={`${box} min-w-[220px] flex-1 disabled:cursor-not-allowed disabled:opacity-60`} />
        <div className="flex flex-col gap-2">
          <select aria-label="Chế độ" value={kind} onChange={e => setKind(e.target.value as KwpKind)} disabled={!connected || !isAdmin} className={`${box} text-xs disabled:opacity-60`}>
            <option value="ideas">💡 Keyword Ideas</option>
            <option value="volume">📊 Volume</option>
          </select>
          {kind === 'ideas' && (
            <select aria-label="Số kết quả" value={limit} onChange={e => setLimit(Number(e.target.value))} disabled={!connected || !isAdmin} className={`${box} text-xs disabled:opacity-60`}>
              {LIMITS.map(n => <option key={n} value={n}>{n} kết quả</option>)}
            </select>
          )}
        </div>
      </div>
      {kind === 'ideas' && (
        <div className="mb-2">
          <label className="sr-only" htmlFor="kwp-site">Domain đối thủ</label>
          <input id="kwp-site" value={site} onChange={e => setSite(e.target.value)} disabled={!connected || !isAdmin} placeholder="Domain đối thủ (tùy chọn), ví dụ example.com"
            className={`${box} w-full text-xs disabled:cursor-not-allowed disabled:opacity-60`} />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={pending || reason !== null} onClick={run}
          className="rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50">
          {pending ? 'Đang chạy…' : 'Chạy →'}
        </button>
        {connected && (
          <span className="tabular text-[11px] text-muted">
            Tốn khoảng {cost} credit · còn {vi(left)} credit hôm nay (giới hạn {vi(dailyLimit)}/ngày)
          </span>
        )}
        {reason && connected && isAdmin && <span className="text-[11px] text-warn">{reason}</span>}
      </div>

      {shown && (
        <div className="mt-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-muted">
              {shown.rows.length} kết quả · {shown.cached ? `Kết quả đã lưu lúc ${when(shown.createdAt)} (không tốn credit)` : `Chạy lúc ${when(shown.createdAt)}, tốn ${shown.credits} credit`}
            </p>
            <button type="button" onClick={copyCsv} className="rounded-md border border-line px-3 py-1 text-[11px] font-semibold text-muted hover:border-accent hover:text-accent">Sao chép CSV</button>
          </div>
          {shown.rows.length === 0 ? <p className="py-3 text-xs text-faint">Không có kết quả.</p> : (
            <div className="max-h-[420px] overflow-auto rounded-lg border border-line">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-bg2 text-left text-[11px] text-muted">
                  <tr><th className="px-3 py-2">Từ khóa</th><th className="px-3 py-2 text-right">Volume/tháng</th><th className="px-3 py-2">Xu hướng</th><th className="px-3 py-2 text-right">CPC (VND)</th><th className="px-3 py-2 text-right">Cạnh tranh</th><th className="px-3 py-2 text-right">Độ khó</th></tr>
                </thead>
                <tbody className="tabular">
                  {shown.rows.map(r => (
                    <tr key={r.keyword} className="border-t border-line/60">
                      <td className="max-w-[260px] truncate px-3 py-1.5 font-medium" title={r.keyword}>{r.isQuestion && <span title="Câu hỏi">❓ </span>}{r.keyword}</td>
                      <td className="px-3 py-1.5 text-right font-semibold">{vi(r.volume)}</td>
                      <td className="px-3 py-1.5"><Trend values={r.trend} /></td>
                      <td className="whitespace-nowrap px-3 py-1.5 text-right">{cpc(r)}</td>
                      <td className="px-3 py-1.5 text-right">{r.competition ?? '–'}</td>
                      <td className="px-3 py-1.5 text-right">{r.difficulty === null ? '–' : r.difficulty.toFixed(1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {runs.length > 0 && (
        <div className="mt-4 border-t border-line pt-3">
          <div className="mb-1.5 text-[11px] font-bold text-muted">Lần tìm gần đây (mở lại không tốn credit)</div>
          <ul className="space-y-1">
            {runs.map(r => (
              <li key={r.id}>
                <button type="button" disabled={pending} onClick={() => open(r.id)} className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-xs hover:bg-line/40 disabled:opacity-60">
                  <span className="shrink-0 rounded bg-bg px-1.5 py-0.5 text-[10px] text-faint">{r.kind === 'ideas' ? 'Ý tưởng' : 'Volume'}</span>
                  <span className="min-w-0 flex-1 truncate" title={r.label}>{r.label || '(không có từ khóa)'}</span>
                  <span className="tabular shrink-0 text-[11px] text-faint">{when(r.createdAt)}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
