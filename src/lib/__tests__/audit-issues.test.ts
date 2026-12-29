import { describe, expect, it } from 'vitest'
import { collectAudit, countAudit, type AuditInput, type AuditItem } from '../audit/issues'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { AuditBySite, groupBySite } from '@/components/AuditBySite'
import { AuditList } from '@/components/AuditList'
import type { Issue, IssueCode, IssueSeverity } from '../seo/rules'
import type { AlertRow, Severity } from '../types'
import type { DomainRow } from '../views'

const sum = (o: Partial<DomainRow['cur']> = {}) => ({ days: 28, clicks: 500, impressions: 5000, ctr: 0.1, position: 5, ...o })
const row = (o: { cur?: Partial<DomainRow['cur']>; hasData?: boolean; sessions?: number | null } = {}): DomainRow => ({
  domain: { hostname: 'a.com', displayName: 'A', groupSlug: 'g', groupName: 'G', deployedOverride: null },
  cur: sum(o.cur), prev: sum(), clicksDelta: null, hasData: o.hasData ?? true, sessions: o.sessions === undefined ? 100 : o.sessions, users: null,
  deployed: true, unreachable: false,
})
const alert = (type: string, severity: Severity = 'high'): AlertRow => ({ id: type, hostname: 'a.com', type, severity, message: `msg ${type}`, status: 'open', createdAt: '2026-12-14T00:00:00Z' })
const issue = (code: IssueCode, path = '/', severity: IssueSeverity = 'medium', field?: Issue['field']): Issue => ({ code, severity, url: `https://a.com${path}`, path, message: `msg ${code}`, current: null, field })
const run = (o: { rows?: DomainRow[]; alerts?: AlertRow[]; issues?: Issue[] }) => collectAudit({
  rows: o.rows ?? [row()], alerts: o.alerts ?? [], dataEnd: '2026-12-11',
  scans: new Map([['a.com', { issues: o.issues ?? [], scannedAt: '2026-12-10T00:00:00Z' }]]),
} satisfies AuditInput)

describe('gom lỗi audit', () => {
  it('web sập chỉ một dòng: lỗi trang chủ, robots, SSL thành bằng chứng; lỗi quét khác ghi là trước khi sập', () => {
    const out = run({
      alerts: [alert('site_down', 'critical')],
      issues: [issue('server_error', '/', 'high'), issue('robots_error', '/robots.txt', 'high'), issue('ssl_invalid', '/', 'high'), issue('server_error', '/bai', 'high'), issue('h1_missing')],
    })
    const down = out.find(i => i.topic === 'outage')!
    expect(down).toMatchObject({ level: 'high', kind: 'data' })
    expect(down.evidence).toHaveLength(3)
    expect(out.map(i => [i.topic, i.beforeOutage]).sort()).toEqual([['outage', false], ['scan:h1_missing', true], ['scan:server_error', true]])
  })
  it('CTR thấp khớp cả ba luật vẫn chỉ một dòng, lấy mức cao nhất', () => {
    const out = run({ rows: [row({ cur: { clicks: 5, impressions: 3000, ctr: 0.0017, position: 5 } })] })
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ topic: 'ctr', level: 'high' })
    expect(out[0].evidence).toHaveLength(2)
  })
  it('thứ hạng: có cảnh báo tụt vị trí thì gợi ý chỉ là bằng chứng', () => {
    const out = run({ rows: [row({ cur: { position: 35 } })], alerts: [alert('position_drop')] })
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ topic: 'rank', title: 'Tụt vị trí trung bình', detail: 'msg position_drop' })
    expect(out[0].evidence).toHaveLength(1)
  })
  it('thiếu số GA4 gộp với luật không thấy mã đo; web có đủ số thì luật vẫn là lỗi quét trang', () => {
    const merged = run({ rows: [row({ sessions: null })], issues: [issue('analytics_missing')] })
    expect(merged.map(i => i.topic)).toEqual(['ga4'])
    expect(merged[0].evidence).toHaveLength(1)
    expect(run({ issues: [issue('analytics_missing')] }).map(i => i.topic)).toEqual(['scan:analytics_missing'])
  })
  it('chỉ có GA4 thì báo thiếu Search Console; không có cả hai thì không báo', () => {
    expect(run({ rows: [row({ hasData: false })] }).map(i => i.title)).toEqual(['Thiếu số Search Console'])
    expect(run({ rows: [row({ hasData: false, sessions: null })] })).toEqual([])
  })
  it('một luật trên nhiều trang là một dòng; chỉ còn High và Medium; web chưa cài gói thì không đánh dấu sửa được', () => {
    const out = run({ issues: [issue('desc_missing', '/a', 'medium', 'description'), issue('desc_missing', '/b', 'medium', 'description'), issue('img_alt', '/a', 'low'), issue('noindex', '/c', 'high')] })
    expect(out.map(i => [i.topic, i.level])).toEqual([['scan:noindex', 'high'], ['scan:img_alt', 'medium'], ['scan:desc_missing', 'medium']].sort((a, b) => Number(b[1] === 'high') - Number(a[1] === 'high')))
    expect(out.find(i => i.topic === 'scan:desc_missing')).toMatchObject({ fixMode: null, evidence: ['/a', '/b'] })
    expect(countAudit(out)).toEqual({ high: 1, medium: 2, data: 0, seo: 3, fixable: 0 })
  })
  it('số trang đếm đủ dù danh sách trang bị cắt; lỗi chung cả web và mục đọc dữ liệu không có số trang', () => {
    const many = Array.from({ length: 14 }, (_, n) => issue('h1_missing', `/p${n}`))
    const out = run({ rows: [row({ sessions: null })], issues: [...many, issue('h1_missing', '/p0'), issue('robots_no_sitemap', '/robots.txt')] })
    const at = (topic: string) => out.find(i => i.topic === topic)!
    expect(at('scan:h1_missing').pages).toBe(14)
    expect(at('scan:h1_missing').evidence).toHaveLength(11)
    expect(at('scan:robots_no_sitemap').pages).toBeNull()
    expect(at('ga4').pages).toBeNull()
  })
  it('cờ sửa được chỉ có ở web đã cài gói: bấm Sửa, nhập nội dung, hoặc không', () => {
    const domain = (hostname: string): DomainRow => ({ ...row(), domain: { ...row().domain, hostname } })
    const issues = [issue('og_missing', '/'), issue('desc_missing', '/b', 'medium', 'description'), issue('h1_missing', '/c')]
    const scan = { issues, scannedAt: '2026-12-10T00:00:00Z' }
    const out = collectAudit({
      rows: [domain('xemtarot.com.vn'), domain('nothue.com'), domain('a.com')], alerts: [], dataEnd: '2026-12-11',
      scans: new Map([['xemtarot.com.vn', scan], ['nothue.com', scan], ['a.com', scan]]),
    } satisfies AuditInput)
    const mode = (host: string, topic: string) => out.find(i => i.hostname === host && i.topic === topic)?.fixMode
    expect(mode('xemtarot.com.vn', 'scan:og_missing')).toBe('click')
    expect(mode('xemtarot.com.vn', 'scan:desc_missing')).toBe('input')
    expect(mode('xemtarot.com.vn', 'scan:h1_missing')).toBeNull()
    for (const host of ['nothue.com', 'a.com']) for (const t of ['scan:og_missing', 'scan:desc_missing', 'scan:h1_missing']) expect(mode(host, t)).toBeNull()
    expect(countAudit(out).fixable).toBe(2)
  })
  it('web không vào được mà chưa có cảnh báo sập: một dòng Medium; đã có cảnh báo thì không thêm', () => {
    const down = { ...row({ hasData: false, sessions: null }), unreachable: true }
    expect(run({ rows: [down] }).map(i => [i.topic, i.level])).toEqual([['outage', 'medium']])
    expect(run({ rows: [down], alerts: [alert('site_down', 'critical')] }).map(i => [i.topic, i.level])).toEqual([['outage', 'high']])
  })
  it('cảnh báo Critical thành High, Medium giữ Medium', () => {
    expect(run({ alerts: [alert('click_drop', 'critical')] })[0].level).toBe('high')
    expect(run({ alerts: [alert('slow_response', 'medium')] })[0].level).toBe('medium')
  })
})

describe('gộp theo web', () => {
  it('lỗi quét gọn một dòng, mục đọc dữ liệu giữ nguyên; nơi khác dùng AuditList không đổi', () => {
    const items = run({ alerts: [alert('click_drop')], issues: [issue('h1_missing', '/a'), issue('h1_missing', '/b'), issue('robots_no_sitemap', '/robots.txt')] })
    const grouped = renderToStaticMarkup(createElement(AuditBySite, { items, names: new Map() }))
    for (const text of ['2 trang', 'cả web', 'quét lúc', 'loại High', 'loại Medium', 'msg click_drop', 'Cách xử lý']) expect(grouped).toContain(text)
    expect(grouped.match(/Cách xử lý/g)).toHaveLength(1)
    for (const text of ['Ví dụ', 'Trang bị ảnh hưởng', 'SEO Audit']) expect(grouped).not.toContain(text)
    const full = renderToStaticMarkup(createElement(AuditList, { items }))
    for (const text of ['Ví dụ', 'Trang bị ảnh hưởng', 'SEO Audit']) expect(full).toContain(text)
  })
  it('web nhiều High đứng trước, rồi nhiều Medium', () => {
    const item = (hostname: string, level: 'high' | 'medium') => ({ hostname, level }) as AuditItem
    const out = groupBySite([item('a', 'medium'), item('a', 'medium'), item('b', 'high'), item('c', 'medium')], new Map())
    expect(out.map(g => [g.hostname, g.count.high, g.count.medium])).toEqual([['b', 1, 0], ['a', 0, 2], ['c', 0, 1]])
  })
})
