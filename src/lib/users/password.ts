// Chính sách mật khẩu (spec 002, 4.4). Hàm thuần, dễ test.
export const MIN_PASSWORD_LENGTH = 10

/** Mật khẩu phổ biến nhất (đều là mật khẩu mà kẻ tấn công thử đầu tiên). So khớp không phân biệt hoa thường. */
const COMMON = new Set([
  '123456', '1234567', '12345678', '123456789', '1234567890', '0123456789', '111111', '000000', '654321',
  'password', 'password1', 'password123', 'passw0rd', 'p@ssw0rd', 'qwerty', 'qwerty123', 'qwertyuiop',
  'abc123', 'abcd1234', 'abc12345', 'iloveyou', 'admin', 'admin123', 'admin1234', 'administrator',
  'welcome', 'welcome1', 'letmein', 'monkey', 'dragon', 'matkhau', 'matkhau123', 'veagroup', 'veagroup123',
  '1q2w3e4r', '1qaz2wsx', 'changeme', 'changeme123', 'default', 'test1234', 'guest',
])

/** Trả về thông báo lỗi tiếng Việt, hoặc null nếu mật khẩu đạt. */
export function validatePassword(password: string, email: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `Mật khẩu phải có ít nhất ${MIN_PASSWORD_LENGTH} ký tự`
  if (password.length > 72) return 'Mật khẩu quá dài (tối đa 72 ký tự)'
  const lower = password.toLowerCase()
  if (COMMON.has(lower)) return 'Mật khẩu quá phổ biến, hãy chọn mật khẩu khác'
  if (/^(.)\1+$/.test(password)) return 'Mật khẩu không được lặp một ký tự'
  const mail = email.trim().toLowerCase()
  const local = mail.split('@')[0] ?? ''
  if (lower === mail || (local.length >= 4 && lower.includes(local))) return 'Mật khẩu không được trùng hoặc chứa email'
  return null
}
