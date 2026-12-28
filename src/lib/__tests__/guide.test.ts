import { describe, expect, it } from 'vitest'
import { GUIDE } from '../seo/guide'
import { ISSUE_LABEL, type IssueCode } from '../seo/rules'

describe('hướng dẫn chi tiết từng loại lỗi', () => {
  it('mọi loại lỗi đều có giải thích, ít nhất một bước sửa và dấu hiệu đã xong', () => {
    for (const code of Object.keys(ISSUE_LABEL) as IssueCode[]) {
      const g = GUIDE[code]
      expect(g, code).toBeDefined()
      expect(g!.why.length, `${code}: why`).toBeGreaterThan(20)
      expect(g!.steps.length, `${code}: steps`).toBeGreaterThan(0)
      expect(g!.verify.length, `${code}: verify`).toBeGreaterThan(10)
    }
  })
  it('không có hướng dẫn cho mã lỗi không tồn tại', () => {
    for (const code of Object.keys(GUIDE)) expect(code in ISSUE_LABEL, code).toBe(true)
  })
})
