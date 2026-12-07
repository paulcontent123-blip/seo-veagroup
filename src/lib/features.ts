/**
 * Giao việc và xử lý cảnh báo (spec 004) đang được ẨN TẠM để bản demo bám sát demo gốc.
 * Mã và dữ liệu giữ nguyên. Bật lại: đặt NEXT_PUBLIC_FEATURE_TASKS=true trong môi trường rồi build/chạy lại.
 */
export const TASKS_ENABLED = process.env.NEXT_PUBLIC_FEATURE_TASKS === 'true'
