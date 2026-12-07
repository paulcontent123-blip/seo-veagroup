import { describe, expect, it } from 'vitest'
import { RULE_CATALOG } from '../seo/catalog'
import { emptyPage, parsePage } from '../seo/parse'
import { findIssues, ISSUE_LABEL } from '../seo/rules'

describe('bảng quy tắc hiển thị khớp luật đang chạy', () => {
  it('đủ mọi loại lỗi, không trùng', () => {
    expect(RULE_CATALOG.map(r => r.code).sort()).toEqual(Object.keys(ISSUE_LABEL).sort())
  })
  it('mức độ trong bảng đúng bằng mức findIssues trả về', () => {
    const dup = '<title>Ngắn</title><meta name="description" content="x"><meta name="robots" content="noindex"><link rel="canonical" href="https://khac.com/"><h1>a</h1><h1>b</h1><img src="a">'
    const pages = [
      parsePage(dup, 'https://a.com/1', 200), parsePage(dup, 'https://a.com/2', 200),
      parsePage('<p>x</p>', 'https://a.com/3', 200), emptyPage('https://a.com/4', 404, null),
    ]
    const level = new Map(RULE_CATALOG.map(r => [r.code, r.severity]))
    const found = findIssues(pages)
    for (const i of found) expect(`${i.code}:${i.severity}`).toBe(`${i.code}:${level.get(i.code)}`)
    expect(new Set(found.map(i => i.code)).size).toBe(RULE_CATALOG.length)   // ví dụ phủ hết mọi luật
  })
})
