import { describe, expect, it } from 'vitest'
import type { AuditItem } from '../audit/issues'
import { DETAIL_HEADER, detailRows, filterAudit, SUMMARY_HEADER, summaryRows } from '../audit/report'

const item = (hostname: string, level: 'high' | 'medium', kind: 'data' | 'seo', fixMode: 'click' | 'input' | null = null): AuditItem => ({
  hostname, level, kind, fixMode, topic: 't', title: 'Lỗi', detail: 'd', fix: null, evidence: ['/a', '/b'], pages: 2,
  asOf: '2026-12-11', fromAlert: false, beforeOutage: false,
})
const items = [item('a.vn', 'medium', 'seo', 'click'), item('b.vn', 'high', 'data'), item('a.vn', 'high', 'data')]
const names = new Map([['a.vn', 'Web A']])

describe('báo cáo audit', () => {
  it('lọc theo web, loại, mức; loại "hệ thống tự sửa" lấy lỗi sửa được từ dashboard (tên cũ ai vẫn dùng được)', () => {
    expect(filterAudit(items, { site: 'a.vn' })).toHaveLength(2)
    expect(filterAudit(items, { kind: 'data', level: 'high' }).map(i => i.hostname)).toEqual(['b.vn', 'a.vn'])
    expect(filterAudit(items, { kind: 'fix' })).toEqual([items[0]])
    expect(filterAudit(items, { kind: 'ai' })).toEqual([items[0]])
    expect(filterAudit(items, {})).toEqual(items)
  })
  it('dòng chi tiết đủ cột; trang tổng mỗi web một dòng, web nhiều High rồi Medium đứng trước', () => {
    const [first] = detailRows(items, names)
    expect(first).toHaveLength(DETAIL_HEADER.length)
    expect(first).toEqual(['Medium', 'a.vn', 'Web A', 'SEO Audit', 'Lỗi', 'd', '', '/a\n/b', 'Bấm Sửa', '11/12/2026'])
    const sum = summaryRows(items, names)
    expect(sum[0]).toHaveLength(SUMMARY_HEADER.length)
    expect(sum).toEqual([['a.vn', 'Web A', 1, 1, 1, 1, 2], ['b.vn', 'b.vn', 1, 0, 1, 0, 1]])
  })
})
