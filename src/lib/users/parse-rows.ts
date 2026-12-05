// Tách danh sách tài khoản Admin nhập vào form (spec 002, 4.2). Hàm thuần.
import { z } from 'zod'
import { validatePassword } from './password'

export interface NewUserRow { email: string; password: string }
export interface RowError { line: number; email: string; reason: string }

const emailSchema = z.email()

/**
 * Hai chế độ:
 * - Có `sharedPassword`: mỗi dòng/mục là một email (tách bằng xuống dòng, dấu phẩy, chấm phẩy hoặc khoảng trắng).
 * - Không có: mỗi dòng là `email<phân cách>mật khẩu` (phân cách: dấu phẩy, chấm phẩy, tab hoặc khoảng trắng đầu tiên).
 *   Mật khẩu có khoảng trắng không được hỗ trợ ở chế độ này.
 */
export function parseRows(input: string, sharedPassword?: string): { rows: NewUserRow[]; errors: RowError[] } {
  const rows: NewUserRow[] = []
  const errors: RowError[] = []
  const seen = new Set<string>()

  const add = (line: number, rawEmail: string, password: string) => {
    const email = rawEmail.trim().toLowerCase()
    if (!emailSchema.safeParse(email).success) return errors.push({ line, email: rawEmail.trim(), reason: 'Email không đúng định dạng' })
    if (seen.has(email)) return errors.push({ line, email, reason: 'Email bị lặp trong danh sách' })
    seen.add(email)
    const bad = validatePassword(password, email)
    if (bad) return errors.push({ line, email, reason: bad })
    rows.push({ email, password })
  }

  if (sharedPassword !== undefined && sharedPassword !== '') {
    input.split(/[\s,;]+/).filter(Boolean).forEach((e, i) => add(i + 1, e, sharedPassword))
  } else {
    input.split(/\r?\n/).forEach((raw, i) => {
      const line = raw.trim()
      if (!line) return
      const m = line.match(/^([^\s,;]+)[\s,;]+(.+)$/)
      if (!m) return errors.push({ line: i + 1, email: line.split(/[\s,;]/)[0], reason: 'Thiếu mật khẩu (định dạng: email, mật khẩu)' })
      add(i + 1, m[1], m[2].trim())
    })
  }
  return { rows, errors }
}
