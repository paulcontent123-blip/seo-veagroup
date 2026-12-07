export const fmtNum = (n: number) => Math.round(n).toLocaleString('vi-VN')
export const fmtPct = (r: number, digits = 1) => (r * 100).toFixed(digits).replace('.', ',') + '%'
export const fmtPos = (n: number) => (n ? n.toFixed(1).replace('.', ',') : '–')
export const fmtDelta = (d: number | null) =>
  d === null ? '–' : `${d > 0 ? '+' : ''}${d.toFixed(1).replace('.', ',')}%`
export const fmtDate = (iso: string) => iso.split('-').reverse().join('/')
export const fmtDuration = (s: number) => `${Math.floor(s / 60)}p ${Math.round(s % 60)}s`
/** Ngày giờ theo giờ Việt Nam. Bắt buộc ghi múi giờ: máy chủ (Vercel) chạy giờ UTC. */
export const fmtDateTime = (iso: string) => new Date(iso).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })
