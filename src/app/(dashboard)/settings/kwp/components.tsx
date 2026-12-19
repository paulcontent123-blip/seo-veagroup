'use client'
import { useState, useTransition } from 'react'
import { withToast } from '@/components/toast'
import type { SettingsState } from '../actions'
import { deleteKwpApiKey, saveKwpApiKey, saveKwpDailyLimit, testKwpKey, type KwpCheck } from './actions'

const primary = 'rounded-md bg-accent px-4 py-[7px] text-xs font-semibold text-white hover:opacity-90 disabled:opacity-60'
const plain = 'rounded-md border border-line bg-bg px-4 py-[7px] text-xs font-semibold text-muted hover:border-accent hover:text-accent disabled:opacity-60'
const label = 'mb-1 block text-[11px] font-bold uppercase tracking-wide text-muted'

export function KwpConnect({ connected, dailyLimit, usedToday }: { connected: boolean; dailyLimit: number; usedToday: number }) {
  const [key, setKey] = useState('')
  const [limit, setLimit] = useState(String(dailyLimit))
  const [info, setInfo] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const run = (f: () => Promise<KwpCheck | SettingsState>, after?: () => void) => start(async () => {
    const r = await withToast(f)
    if (r?.ok) { setInfo(typeof r.ok === 'string' ? r.ok : null); after?.() }
  })

  return (
    <div>
      <div className="mb-2.5 flex flex-wrap items-center gap-2">
        <span className={`rounded-lg px-2 py-0.5 text-[10px] ${connected ? 'bg-ok/15 text-ok' : 'bg-bg text-faint'}`}>{connected ? 'Đã lưu API key' : 'Chưa kết nối'}</span>
        {connected && <span className="tabular text-[11px] text-muted">Hôm nay đã dùng {usedToday.toLocaleString('vi-VN')} / {dailyLimit.toLocaleString('vi-VN')} credit</span>}
      </div>

      <label className={label} htmlFor="kwp-key">{connected ? 'Thay API key' : 'API key'} (cần gói Starter hoặc Pro)</label>
      <input id="kwp-key" type="password" value={key} onChange={e => setKey(e.target.value)} autoComplete="off" spellCheck={false}
        placeholder="kwp_live_..." className="mb-1.5 w-full rounded-lg border border-line bg-bg px-3 py-2 font-mono text-xs outline-none focus:border-accent" />
      <p className="mb-2.5 text-[11px] text-faint">Kiểm tra gọi GET /usage (không tốn credit). Key chỉ được lưu khi kiểm tra thành công, được mã hóa trên máy chủ và không hiển thị lại.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={pending || !key.trim()} className={plain} onClick={() => run(() => testKwpKey(key))}>{pending ? 'Đang chạy…' : 'Kiểm tra'}</button>
        <button type="button" disabled={pending || !key.trim()} className={primary} onClick={() => run(() => saveKwpApiKey(key), () => setKey(''))}>Lưu API Key →</button>
        <button type="button" disabled={pending || !connected} className={`${plain} !text-bad`}
          onClick={() => { if (confirm('Xóa API key keywordplanner.vn đã lưu?')) run(deleteKwpApiKey, () => setInfo(null)) }}>Xóa key</button>
      </div>
      {info && <p className="mt-2 text-[11px] text-ok">{info}</p>}

      <div className="mt-3 border-t border-line pt-3">
        <label className={label} htmlFor="kwp-limit">Giới hạn credit mỗi ngày (0 = tạm khóa)</label>
        <div className="flex flex-wrap items-center gap-2">
          <input id="kwp-limit" type="number" min={0} max={1000} step={1} inputMode="numeric" value={limit} onChange={e => setLimit(e.target.value)}
            className="tabular w-28 rounded-lg border border-line bg-bg px-3 py-2 text-xs outline-none focus:border-accent" />
          <button type="button" disabled={pending} className={plain} onClick={() => run(() => saveKwpDailyLimit(Number(limit)))}>Lưu giới hạn</button>
        </div>
        <p className="mt-1.5 text-[11px] text-faint">Ý tưởng tốn 2 credit mỗi lần; Volume tốn 1 credit cho mỗi 10 từ khóa. Gói Starter cho tối đa 10% credit của tháng mỗi ngày.</p>
      </div>
    </div>
  )
}
