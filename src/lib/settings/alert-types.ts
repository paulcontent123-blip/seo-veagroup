// Bốn loại cảnh báo bật/tắt được ở Settings (thay đổi 030). Trạng thái lưu ở `alert_rules.enabled`; job đồng bộ và uptime tự bỏ qua loại bị tắt.
import type { AlertParams } from '../rules/alerts'

export type AlertType = keyof AlertParams

export interface AlertTypeInfo {
  label: string
  desc: string
  /** Câu nhắc thêm trong hộp xác nhận, cho loại mà tắt đi thì có thể bỏ sót sự cố nặng. */
  warn?: string
}

export const ALERT_TYPE_INFO: Record<AlertType, AlertTypeInfo> = {
  click_drop: { label: 'Clicks giảm', desc: 'Clicks từ Google giảm mạnh so với kỳ trước. Giảm rất mạnh thì gửi email.', warn: 'Tắt loại này thì cũng không còn email khi clicks giảm rất mạnh.' },
  position_drop: { label: 'Tụt vị trí trung bình', desc: 'Vị trí trung bình trên Google xấu đi so với kỳ trước.' },
  slow_response: { label: 'Máy chủ phản hồi chậm', desc: 'Thời gian phản hồi trung bình vượt ngưỡng. Cần người phụ trách hosting xử lý.' },
  site_down: { label: 'Web không truy cập được', desc: 'Web lỗi nhiều lần kiểm tra liên tiếp. Có gửi email.', warn: 'CHÚ Ý: tắt loại này thì web sập sẽ không còn ai được báo, kể cả qua email.' },
}

export const ALERT_TYPE_LIST = Object.keys(ALERT_TYPE_INFO) as AlertType[]
export const isAlertType = (v: unknown): v is AlertType => typeof v === 'string' && Object.hasOwn(ALERT_TYPE_INFO, v)

export function confirmDisableText(type: AlertType, open: number): string {
  const { label, warn } = ALERT_TYPE_INFO[type]
  const closing = open > 0 ? `${open} cảnh báo đang mở sẽ được đóng.` : 'Hiện không có cảnh báo nào đang mở.'
  return [`Tắt cảnh báo "${label}" cho mọi web?`, closing, ...(warn ? [warn] : [])].join('\n\n')
}
