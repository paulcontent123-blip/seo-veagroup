'use client'
import { useState, useTransition } from 'react'
import { toast, withToast } from '@/components/toast'
import type { SettingsState } from '../actions'
import { autoDetectGa4 } from '../google/actions'
import { addGa4Mapping, importGa4Mapping, removeGa4Domain } from './actions'

const input = 'w-full rounded-lg border border-line bg-bg2 px-2.5 py-1.5 text-xs outline-none focus:border-accent'
const primary = 'rounded-md bg-accent px-4 py-[7px] text-xs font-semibold text-white hover:opacity-90 disabled:opacity-60'
const plain = 'rounded-md border border-line bg-bg2 px-4 py-[7px] text-xs font-semibold text-muted hover:border-accent hover:text-accent disabled:opacity-60'

/** Mapping VEA lấy từ bản demo gốc, để Admin rà lại rồi mới lưu. */
const VEA_SAMPLE = {
  '560945706': ['muabaohiem.net'], '555351728': ['nothue.com'], '551514045': ['suaembe.com'], '560891276': ['tranhchap.com.vn'],
  '553133618': ['veagroup.global'], '552662149': ['vieclamcongnhan.com'], '554698247': ['bookingmodel.com'], '561152557': ['chungchi.net'],
  '561726834': ['dangkydoanhnghiep.net'], '560881587': ['dangkygiayphep.vn'], '551699217': ['danhbaluatsu.asia'],
  '561114106': ['dichvuthue.net'], '445226268': ['bookingkoc.com.vn'], '445227817': ['bookingkols.com.vn'],
}

export function Ga4Mapping({ mapping, domains, canDetect }: { mapping: Record<string, string[]>; domains: string[]; canDetect: boolean }) {
  const [tab, setTab] = useState<'manual' | 'bulk' | 'auto'>('manual')
  const [pid, setPid] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const [json, setJson] = useState('')
  const [pending, start] = useTransition()
  const run = (f: () => Promise<SettingsState>, after?: () => void) => start(async () => { const r = await withToast(f); if (r?.ok) after?.() })
  const entries = Object.entries(mapping)

  return (
    <div className="mt-3.5 border-t border-line pt-3">
      <p className="mb-1.5 text-[11px] font-bold text-muted">🗺 GA4 Property → Domains</p>
      <div className="mb-2.5 inline-flex overflow-hidden rounded-lg border border-line">
        {([['manual', '✏️ Thêm từng cái'], ['bulk', '📋 Paste JSON bulk'], ['auto', '🔍 Auto-detect']] as const).map(([v, l], i) => (
          <button key={v} type="button" onClick={() => setTab(v)}
            className={`px-3 py-1.5 text-[11px] ${i ? 'border-l border-line' : ''} ${tab === v ? 'bg-accent/15 font-semibold text-accent' : 'bg-bg text-muted'}`}>{l}</button>
        ))}
      </div>

      {entries.length === 0 ? <p className="mb-3 text-[11px] text-faint">Chưa có mapping.</p> : (
        <ul className="mb-3 grid gap-1.5">
          {entries.map(([id, hosts]) => (
            <li key={id} className="flex flex-wrap items-center gap-1.5 rounded-md bg-bg px-2.5 py-1.5 text-xs">
              <span className="font-mono font-semibold">{id}</span><span className="text-faint">→</span>
              {hosts.map(h => (
                <span key={h} className="inline-flex items-center gap-1 rounded-md border border-line bg-bg2 px-1.5 py-0.5 text-[11px]">
                  {h}
                  <button type="button" disabled={pending} aria-label={`Gỡ ${h}`} className="text-faint hover:text-bad" onClick={() => run(() => removeGa4Domain(h))}>✕</button>
                </span>
              ))}
            </li>
          ))}
        </ul>
      )}

      <div className="rounded-lg border border-line bg-bg p-2.5">
        {tab === 'manual' && (
          <div className="grid gap-2">
            <p className="text-[11px] font-semibold text-muted">+ Thêm Property</p>
            <input value={pid} onChange={e => setPid(e.target.value)} placeholder="Property ID (VD: 123456789)" aria-label="Property ID" inputMode="numeric" className={input} />
            <p className="text-[11px] text-faint">Chọn domain thuộc Property này:</p>
            <div className="grid max-h-40 grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-1 overflow-y-auto">
              {domains.map(h => (
                <label key={h} className="flex items-center gap-1.5 text-[11px]">
                  <input type="checkbox" checked={picked.includes(h)} onChange={e => setPicked(p => (e.target.checked ? [...p, h] : p.filter(x => x !== h)))} />
                  <span className="truncate">{h}</span>
                </label>
              ))}
            </div>
            <button type="button" disabled={pending} className={`${primary} w-fit`} onClick={() => run(() => addGa4Mapping(pid, picked), () => { setPid(''); setPicked([]) })}>Lưu Property</button>
          </div>
        )}
        {tab === 'bulk' && (
          <div className="grid gap-2">
            <p className="text-[11px] text-faint">Paste JSON mapping, định dạng: <code className="rounded bg-bg2 px-1">{'{"propId":["domain1","domain2"]}'}</code></p>
            <textarea rows={7} value={json} onChange={e => setJson(e.target.value)} aria-label="JSON mapping" spellCheck={false} className={`${input} font-mono`}
              placeholder={'{\n  "555351728": ["nothue.com"]\n}'} />
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={pending || !json.trim()} className={primary} onClick={() => run(() => importGa4Mapping(json))}>📥 Import &amp; Lưu</button>
              <button type="button" className={plain} onClick={() => { setJson(JSON.stringify(mapping, null, 2)); toast('Đã đưa mapping hiện tại vào ô để sao chép') }}>📤 Export hiện tại</button>
              <button type="button" className={plain} onClick={() => setJson(JSON.stringify(VEA_SAMPLE, null, 2))}>📌 Load mẫu VEA</button>
            </div>
            <p className="text-[11px] text-faint">Import gộp vào mapping hiện có. Mẫu VEA chép từ demo gốc, hãy đối chiếu Property ID trước khi lưu.</p>
          </div>
        )}
        {tab === 'auto' && (
          <div className="grid gap-2">
            <p className="text-[11px] text-faint">{canDetect ? 'Lấy property từ Service Account và gán theo địa chỉ web stream.' : 'Cần kết nối Google (lưu khóa) trước.'}</p>
            <button type="button" disabled={pending || !canDetect} className={`${primary} w-fit`} onClick={() => run(autoDetectGa4)}>🔍 Lấy danh sách Properties</button>
          </div>
        )}
      </div>
    </div>
  )
}
