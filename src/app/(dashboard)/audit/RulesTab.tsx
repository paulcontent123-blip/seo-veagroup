// Tab "Bộ quy tắc": giải thích cảnh báo, lỗi quét và nhận xét dựa vào đâu. Số lấy từ cấu hình đang chạy.
import Link from 'next/link'
import { Panel } from '@/components/ui'
import type { AlertParams } from '@/lib/rules/alerts'
import { INSIGHT_RULES } from '@/lib/rules/insight'
import { RULE_CATALOG } from '@/lib/seo/catalog'
import { HOW_TO, ISSUE_LABEL, type IssueSeverity } from '@/lib/seo/rules'

const SEV: Record<IssueSeverity, [string, string]> = {
  high: ['Cao', 'bg-bad/15 text-bad'], medium: ['Vừa', 'bg-warn/15 text-warn'], low: ['Thấp', 'bg-line text-muted'],
}
/** Nguồn của các mã ở cột "Tiêu chí" (có file Excel để tải). */
const CHECKLIST_URL = 'https://wriai.com/vi/seo-checklist'
const Tag = ({ text, cls }: { text: string; cls: string }) => <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${cls}`}>{text}</span>

function Table({ head, rows }: { head: string[]; rows: React.ReactNode[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full">
        <thead><tr className="border-b border-line text-left">{head.map(h => <th key={h} className="px-4">{h}</th>)}</tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-line/60 last:border-0">
              {r.map((c, j) => <td key={j} className={`px-4 ${j === 0 ? 'font-semibold' : ''}`}>{c}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function RulesTab({ params, disabled, isAdmin }: { params: AlertParams; disabled: Set<string>; isAdmin: boolean }) {
  const state = (type: string) => (disabled.has(type) ? <Tag text="Đang tắt" cls="bg-line text-muted" /> : <Tag text="Đang bật" cls="bg-ok/15 text-ok" />)
  const { click_drop: c, position_drop: p, slow_response: s, site_down: d } = params
  return (
    <>
      <div id="canh-bao" className="scroll-mt-16">
        <Panel title="Cảnh báo" sub="Tính mỗi lần đồng bộ, từ số Search Console và kết quả kiểm tra website"
          action={isAdmin ? <Link href="/settings" className="rounded-lg border border-line px-3 py-1.5 text-xs font-semibold hover:text-accent">Sửa ngưỡng ở Settings →</Link> : undefined}>
          <Table head={['Loại', 'Điều kiện báo', 'Mức', 'Trạng thái']} rows={[
            ['Giảm clicks', `Giảm trên ${c.high_pct}% so với ${c.window_days} ngày liền trước, và kỳ trước có từ ${c.min_clicks} clicks`, `Critical nếu giảm trên ${c.critical_pct}%, còn lại High`, state('click_drop')],
            ['Tụt hạng', `Vị trí trung bình xấu đi trên ${p.min_diff} bậc, mỗi kỳ có từ ${p.min_impressions} lượt hiển thị`, 'High', state('position_drop')],
            ['Phản hồi chậm', `Trung bình trên ${s.threshold_ms} ms trong 3 ngày, từ ${s.min_checks} lần đo`, `High nếu trên ${s.high_ms} ms, còn lại Medium`, state('slow_response')],
            ['Website sập', `Lỗi ${d.consecutive} lần kiểm tra liên tiếp (từng truy cập được trước đó)`, 'Critical', state('site_down')],
          ]} />
        </Panel>
      </div>

      <div id="quet-trang" className="scroll-mt-16">
        <Panel title="Lỗi khi quét trang" sub="Đọc HTML thật của tối đa 20 trang mỗi website. Mức độ ưu tiên do hệ thống đặt."
          action={<a href={CHECKLIST_URL} target="_blank" rel="noopener noreferrer" className="rounded-lg border border-line px-3 py-1.5 text-xs font-semibold hover:text-accent">Tài liệu tham khảo: Wriai SEO Checklist ↗</a>}>
          <Table head={['Lỗi', 'Tiêu chí', 'Mức', 'Điều kiện', 'Cách sửa', 'Cơ sở']} rows={RULE_CATALOG.map(r => [
            ISSUE_LABEL[r.code],
            <span key="c" className="whitespace-nowrap text-xs text-muted">{r.criteria.join(', ') || '–'}</span>,
            <Tag key="s" text={SEV[r.severity][0]} cls={SEV[r.severity][1]} />,
            r.condition,
            HOW_TO[r.code] ?? (r.code.startsWith('title') ? 'Đặt tiêu đề riêng, đúng nội dung, vừa độ dài' : 'Viết mô tả riêng, đúng nội dung, vừa độ dài'),
            <Tag key="g" text={r.google ? 'Hướng dẫn Google' : 'Thông lệ SEO'} cls={r.google ? 'bg-accent/10 text-accent' : 'bg-line text-muted'} />,
          ])} />
        </Panel>
      </div>

      <div id="nhan-xet" className="scroll-mt-16">
        <Panel title="Nhận xét tự động (trang chi tiết domain)" sub="Ghép cảnh báo đang mở, lỗi quét trang (tối đa 4 loại) và các điều kiện dưới đây. Không dùng AI.">
          <Table head={['Nhận xét', 'Điều kiện', 'Nhãn']} rows={INSIGHT_RULES.map(r => [r.name, r.condition, r.tag])} />
        </Panel>
      </div>

      <p className="text-xs text-muted">
        Cột &ldquo;Tiêu chí&rdquo; là mã trong checklist SEO mà luật có liên quan, thường chỉ kiểm được một phần: không có lỗi chưa có nghĩa là đạt tiêu chí. Các con số là ngưỡng của hệ thống, không phải quy định của Google. &ldquo;Hướng dẫn Google&rdquo; nghĩa là việc nên làm phù hợp tài liệu công khai của Google, không phải đánh giá do Google trả về.
      </p>
    </>
  )
}
