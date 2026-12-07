'use client'
import { useState, useTransition } from 'react'
import { toast, withToast } from '@/components/toast'
import type { SettingsState } from '../actions'
import { checkGoogle, deleteGoogleKey, saveGoogleKey, switchToLive, type CheckResult } from './actions'

const primary = 'rounded-md bg-accent px-4 py-[7px] text-xs font-semibold text-white hover:opacity-90 disabled:opacity-60'
const plain = 'rounded-md border border-line bg-bg px-4 py-[7px] text-xs font-semibold text-muted hover:border-accent hover:text-accent disabled:opacity-60'

export function GoogleConnect({ email, live }: { email: string | null; live: boolean }) {
  const [json, setJson] = useState('')
  const [result, setResult] = useState<CheckResult | null>(null)
  const [pending, start] = useTransition()
  const run = (f: () => Promise<SettingsState>, after?: () => void) => start(async () => { const r = await withToast(f); if (r?.ok) after?.() })
  const check = () => start(async () => {
    try {
      const r = await checkGoogle()
      setResult(r)
      if (r.error) toast(r.error, 'error')
    } catch { toast('Không kiểm tra được kết nối', 'error') }
  })

  return (
    <div>
      <div className="mb-2.5 flex flex-wrap items-center gap-2">
        <span className="grid h-[22px] w-[22px] place-items-center rounded bg-[#4285f4] text-[10px] font-bold text-white">G</span>
        <span className="text-xs font-bold">Google Search Console + Analytics 4</span>
        <span className={`rounded-lg px-2 py-0.5 text-[10px] ${email ? 'bg-ok/15 text-ok' : 'bg-bg text-faint'}`}>{email ? 'Đã lưu khóa' : 'Chưa kết nối'}</span>
      </div>
      {email && <p className="mb-2 break-all text-[11px] text-muted">Service account: <b>{email}</b> (thêm địa chỉ này vào từng property)</p>}

      <label className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-muted" htmlFor="sa-json">
        {email ? 'Thay khóa khác' : 'Service Account JSON'} (dán toàn bộ nội dung file .json)
      </label>
      <textarea id="sa-json" rows={4} value={json} onChange={e => setJson(e.target.value)} spellCheck={false} autoComplete="off"
        placeholder='{"type":"service_account","project_id":"...","private_key":"...","client_email":"...@....iam.gserviceaccount.com"}'
        className="w-full rounded-lg border border-line bg-bg px-3 py-2 font-mono text-xs outline-none focus:border-accent" />
      <p className="mb-2.5 mt-1.5 text-[11px] text-faint">Một khóa dùng cho cả GSC và GA4. Khóa được mã hóa trên máy chủ, không hiển thị lại.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={pending || !json.trim()} className={primary} onClick={() => run(() => saveGoogleKey(json), () => { setJson(''); setResult(null) })}>Kết nối →</button>
        <button type="button" disabled={pending || !email} className={plain} onClick={check}>{pending ? 'Đang chạy…' : 'Kiểm tra kết nối'}</button>
        <button type="button" disabled={pending || !email} className={`${plain} !text-bad`} onClick={() => { if (confirm('Xóa khóa Google đã lưu?')) run(deleteGoogleKey, () => setResult(null)) }}>Xóa key</button>
      </div>

      {result && !result.error && (
        <div className="mt-3 space-y-1.5 rounded-lg border border-line bg-bg p-3 text-[11px]">
          {result.gsc?.error ? <p className="text-bad">Search Console: {result.gsc.error}</p> : (
            <>
              <p className="text-ok">Search Console đọc được {result.gsc?.matched.length} domain{result.gsc?.matched.length ? `: ${result.gsc.matched.join(', ')}` : ''}</p>
              {!!result.gsc?.missing.length && <p className="text-warn">Chưa cấp quyền ({result.gsc.missing.length}): {result.gsc.missing.join(', ')}</p>}
            </>
          )}
          {result.ga4?.error ? <p className="text-bad">GA4: {result.ga4.error}</p> : <p className="text-ok">GA4: thấy {result.ga4?.properties} property. Gán cho domain ở mục bên dưới (có Auto-detect).</p>}
        </div>
      )}

      {email && (
        <div className="mt-3 border-t border-line pt-3">
          {live ? <p className="text-[11px] font-semibold text-ok">Đang dùng số liệu thật. Bấm ↻ Sync để lấy số mới.</p> : (
            <>
              <p className="mb-2 text-[11px] text-faint">Đang dùng số mô phỏng. Nên bấm Kiểm tra kết nối và gán GA4 trước khi chuyển.</p>
              <button type="button" disabled={pending} className="rounded-md bg-ok px-4 py-[7px] text-xs font-semibold text-white hover:opacity-90 disabled:opacity-60"
                onClick={() => { if (confirm('Chuyển sang số liệu thật?\n\nToàn bộ số MÔ PHỎNG và cảnh báo sinh từ chúng sẽ bị XÓA (không hoàn tác). Domain chưa cấp quyền sẽ để trống.')) run(switchToLive) }}>
                {pending ? 'Đang chuyển và đồng bộ…' : 'Chuyển sang dữ liệu thật'}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
