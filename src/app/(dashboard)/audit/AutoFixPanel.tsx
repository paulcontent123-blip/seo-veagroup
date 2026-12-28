import { fmtDateTime } from '@/lib/format'
import { AUTO_RUN_CAP, type AutoSetting } from '@/lib/seo/autorun'
import { AutoFixToggle } from './forms'

interface Preview { total: number; thisRun: number; remaining: number; canonical: number; share: number }

/** Khối "Tự sửa" của một web (thay đổi 028): trạng thái, bật tắt, kết quả lượt gần nhất, cảnh báo khi chặn an toàn đã kích hoạt. */
export function AutoFixPanel({ site, isDemo, isAdmin, setting, preview }: { site: string; isDemo: boolean; isAdmin: boolean; setting: AutoSetting; preview: Preview | null }) {
  const on = !!setting.enabledAt
  const run = setting.lastRun
  return (
    <div className="space-y-2">
      {run?.reverted && (
        <div className="rounded-xl border border-bad/40 bg-bad/10 px-4 py-3 text-xs text-bad">
          <b className="text-[13px]">Tự sửa đã hoàn tác và tự tắt</b> · {fmtDateTime(run.at)}
          <p className="mt-0.5">{run.reason}.{run.paths?.length ? ` Trang bị ảnh hưởng: ${run.paths.slice(0, 5).join(', ')}${run.paths.length > 5 ? ` và ${run.paths.length - 5} trang khác` : ''}.` : ''} Kiểm tra các trang đó trên web trước khi bật lại.</p>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-card px-4 py-3 text-xs">
        <div className="min-w-0 flex-1 basis-72">
          <b className="text-[13px]">Tự sửa: <span className={on ? 'text-ok' : 'text-muted'}>{on ? 'đang bật' : 'đang tắt'}</span></b>
          <span className="block text-muted">
            Khi bật, mỗi lần quét hệ thống tự thêm canonical còn thiếu và thẻ chia sẻ, tối đa {AUTO_RUN_CAP} trang mỗi lượt, rồi quét lại để kiểm. Nếu trang vừa sửa xuất hiện lỗi nặng mới
            (trang lỗi, noindex, mất tiêu đề), hệ thống hoàn tác đợt đó và tự tắt. Các lỗi khác (noindex, canonical trỏ nơi khác, tiêu đề, mô tả) vẫn cần người.
            {!isDemo && ' Chỉ bật được khi web đã cài gói nhận sửa đổi.'}
          </span>
          {!on && preview && (
            <span className="mt-1 block">
              {preview.total > 0
                ? <>Nếu bật bây giờ, lượt đầu sẽ sửa <b>{preview.thisRun} trang</b> (canonical: {preview.canonical}, thẻ chia sẻ: {preview.share}){preview.remaining > 0 ? `, còn ${preview.remaining} trang cho lượt sau` : ''}.</>
                : <span className="text-muted">Lần quét gần nhất không có lỗi nào thuộc loại tự sửa được.</span>}
            </span>
          )}
          {run && !run.reverted && (
            <span className="mt-1 block text-muted">
              Lượt gần nhất {fmtDateTime(run.at)}: {run.skipped ? <span className="text-warn">không sửa vì {run.skipped.charAt(0).toLowerCase() + run.skipped.slice(1)}</span> : <>đã sửa <b className="text-fg">{run.fixed}</b> trang{run.remaining ? `, còn ${run.remaining} trang cho lượt sau` : ''}{run.notRefreshed ? `, ${run.notRefreshed} trang web chưa làm mới được (web tự cập nhật trong tối đa 1 giờ)` : ''}</>}.
            </span>
          )}
        </div>
        {isAdmin && <AutoFixToggle on={on} site={site} />}
      </div>
    </div>
  )
}
