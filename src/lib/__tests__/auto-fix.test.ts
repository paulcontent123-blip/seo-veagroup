import { fixFieldOf } from '../seo/fixes'
import { describe, expect, it } from 'vitest'
import { AUTO_CODES, autoFixes } from '../seo/auto'
import type { IssueCode } from '../seo/rules'

const issue = (code: IssueCode, path: string) => ({ code, path })
const ON = '2026-12-15T05:00:00Z'
const hist = (path: string, field: string, status: 'applied' | 'reverted', reverted_at: string | null = null) => ({ path, field, status, reverted_at })

describe('chế độ Tự sửa', () => {
  it('chỉ sửa loại an toàn; không đụng noindex, canonical trỏ nơi khác, tiêu đề', () => {
    const out = autoFixes([
      issue('canonical_missing', '/a'), issue('og_missing', '/b'), issue('noindex', '/c'), issue('snippet_blocked', '/d'),
      issue('canonical_other_host', '/e'), issue('canonical_not_self', '/f'), issue('title_missing', '/g'),
    ], [], ON)
    expect(out).toEqual([{ path: '/a', field: 'canonical', value: 'self' }, { path: '/b', field: 'share', value: 'auto' }])
  })
  it('người hoàn tác sau khi bật thì máy không sửa lại; hoàn tác từ trước đó thì vẫn sửa', () => {
    const issues = [issue('canonical_missing', '/a'), issue('og_missing', '/b'), issue('og_missing', '/c')]
    const out = autoFixes(issues, [
      hist('/a', 'canonical', 'reverted', '2026-12-15T06:00:00Z'),
      hist('/b', 'share', 'reverted', '2026-12-15T04:00:00Z'),
      hist('/c', 'share', 'applied'),
    ], ON)
    expect(out.map(f => f.path)).toEqual(['/b'])
  })
  it('trang trùng nội dung: không sửa canonical (mọi loại), vẫn sửa thẻ chia sẻ và trang khác', () => {
    const out = autoFixes([
      issue('canonical_to_home', '/a'), issue('canonical_missing', '/b'), issue('canonical_not_https', '/c'), issue('canonical_pagination', '/d'),
      issue('og_missing', '/a'), issue('canonical_to_home', '/khac'),
      // Lỗi trùng đứng sau lỗi canonical trong danh sách vẫn phải chặn được.
      issue('content_duplicate', '/a'), issue('content_duplicate', '/b'), issue('content_duplicate', '/c'), issue('content_duplicate', '/d'),
    ], [], ON)
    expect(out).toEqual([{ path: '/a', field: 'share', value: 'auto' }, { path: '/khac', field: 'canonical', value: 'self' }])
  })
})

it('lỗi nào cho tự sửa thì phải có cách sửa', () => {
  for (const code of AUTO_CODES) expect(fixFieldOf(code), code).not.toBeNull()
})
