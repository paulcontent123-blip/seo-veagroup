type Cell = string | number | null | undefined

/** Ô bắt đầu bằng = + - @ bị Excel hiểu là công thức; thêm dấu nháy cho ô văn bản như vậy. */
function cell(v: Cell): string {
  if (v === null || v === undefined) return ''
  if (typeof v === 'number') return String(v)
  const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** CSV có BOM để Excel đọc đúng tiếng Việt. */
export function toCsv(header: string[], rows: Cell[][]): string {
  return '﻿' + [header, ...rows].map(r => r.map(cell).join(',')).join('\r\n') + '\r\n'
}
