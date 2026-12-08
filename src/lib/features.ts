/**
 * Giao việc và xử lý cảnh báo (spec 004) đang được ẨN TẠM để bản demo bám sát demo gốc.
 * Mã và dữ liệu giữ nguyên. Bật lại: đặt NEXT_PUBLIC_FEATURE_TASKS=true trong môi trường rồi build/chạy lại.
 */
export const TASKS_ENABLED = process.env.NEXT_PUBLIC_FEATURE_TASKS === 'true'

/**
 * Dòng "Site mẫu" trong danh sách SEO Audit, ẨN theo yêu cầu. Trang /audit/demo vẫn mở được bằng đường dẫn.
 * Hiện lại: đặt NEXT_PUBLIC_FEATURE_DEMO_SITE=true rồi build/chạy lại.
 */
export const DEMO_SITE_LISTED = process.env.NEXT_PUBLIC_FEATURE_DEMO_SITE === 'true'
