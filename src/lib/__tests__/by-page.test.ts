import { describe, expect, it } from 'vitest'
import { beforeAfter, findPage, groupByPage, noIndexReason, pageBases, pageHref, readablePath } from '../seo/by-page'
import { emptyPage, parsePage } from '../seo/parse'
import { findIssues, type Issue } from '../seo/rules'
import type { SiteChecks } from '../seo/site-checks'
import { DEMO_SITE } from '../seo/store'
import type { TrackRow } from '../seo/tracking'

const url = (p: string) => `https://a.com${p}`
const good = `<html lang="vi"><head><title>Dịch vụ booking KOL uy tín</title><meta name="description" content="${'Mô tả đủ dài cho trang dịch vụ này. '.repeat(2)}">
<meta name="viewport" content="width=device-width"><link rel="canonical" href="${url('/tot')}"><meta property="og:title" content="x"><meta property="og:image" content="x">
<script type="application/ld+json">{"@type":"Service"}</script></head><body><h1>Một H1</h1><p>${'Nội dung trang dịch vụ. '.repeat(12)}</p><a href="/">Trang chủ</a><script src="https://www.googletagmanager.com/gtag/js?id=G-ABCDEFGH12"></script></body></html>`
const pages = [parsePage(good, url('/tot'), 200), parsePage('<p>x</p>', url('/xau'), 200), parsePage('<p>x</p>', url('/tin-t%E1%BB%A9c?page=2'), 200)]
const site = {
  origin: 'https://a.com', robots: { status: 404, html: false, bytes: 0, sitemaps: [], blockedGoogle: [], blockedBing: [] }, certs: [], badCanonicals: [],
  http: [{ host: 'a.com', status: 200, location: null, ok: false }, { host: 'www.a.com', status: 200, location: null, ok: false }],
} as unknown as SiteChecks
const issues = findIssues(pages, site)
const track = (code: string, path: string, status: TrackRow['status']) => ({ code, path, url: url(path), status } as TrackRow)

describe('groupByPage: xem theo từng trang', () => {
  it('không mất, không đếm trùng lỗi: tổng các trang cộng lỗi chung bằng tổng lỗi của web', () => {
    const { rows, common } = groupByPage(pages, issues, null)
    expect(rows.reduce((n, r) => n + r.issues.length, 0) + common.length).toBe(issues.length)
    for (const r of rows) {
      expect(r.high + r.medium).toBe(r.issues.length)
      expect(r.ways[1] + r.ways[2] + r.ways[3]).toBe(r.issues.length)
    }
  })
  it('lỗi robots.txt và http để riêng, không gán cho trang chủ hay trang nào', () => {
    const { rows, common } = groupByPage([...pages, parsePage(good, url('/'), 200)], issues, null)
    expect(common.map(i => i.code).sort()).toEqual(['http_redirect', 'http_redirect', 'robots_invalid'])
    expect(rows.find(r => r.path === '/')?.issues).toEqual([])
  })
  it('trang không lỗi vẫn có dòng và nằm cuối; trang nhiều lỗi đứng trước', () => {
    const { rows } = groupByPage(pages, issues, null)
    expect(rows).toHaveLength(3)
    expect(rows.at(-1)).toMatchObject({ path: '/tot', high: 0, medium: 0 })
    expect(rows[0].issues.length).toBeGreaterThan(0)
  })
  it('tiến độ tính riêng từng trang, bỏ lỗi chung của web', () => {
    const { rows } = groupByPage(pages, issues, [track('title_missing', '/xau', 'fixed'), track('h1_missing', '/xau', 'reopened'), track('http_redirect', '/xau', 'open')])
    expect(rows.find(r => r.path === '/xau')).toMatchObject({ fixed: 1, open: 1 })
    expect(rows.find(r => r.path === '/tot')).toMatchObject({ fixed: 0, open: 0 })
  })
  it('lỗi của trang không có trong danh sách trang không bị bỏ rơi', () => {
    const lost = { ...issues.find(i => i.code === 'title_missing')!, path: '/la' } as Issue
    expect(groupByPage(pages, [lost], null).common).toEqual([lost])
  })
})

describe('vì sao trang chưa có trạng thái index', () => {
  it('chỉ trang mã 200 là được hỏi Google', () => {
    const list = [parsePage(good, url('/tot'), 200), parsePage('<p>x</p>', url('/mat'), 404), emptyPage(url('/chuyen'), 301, null), emptyPage(url('/hong'), null, 'timeout')]
    expect(pageBases(list, null).map(p => p.ok)).toEqual([true, false, false, false])
  })
  it('mỗi trường hợp một câu', () => {
    expect(noIndexReason('a.com', true)).toMatchObject({ label: 'Chưa hỏi', note: 'Chưa hỏi Google. Dự kiến có trong 7 ngày, hệ thống tự lấy.' })
    expect(noIndexReason('a.com', false)).toEqual({ label: 'Không hỏi', hint: 'Trang đang lỗi hoặc chuyển hướng', note: 'Không hỏi Google vì trang đang lỗi hoặc chuyển hướng.' })
  })
  it('site mẫu không bao giờ được hỏi, kể cả trang lỗi', () => {
    for (const ok of [true, false]) expect(noIndexReason(DEMO_SITE, ok)).toMatchObject({ label: 'Chưa hỏi', note: 'Site mẫu không hỏi Google.' })
  })
})

describe('đường dẫn trên địa chỉ', () => {
  it('đi và về đúng trang, kể cả có tham số và dấu tiếng Việt', () => {
    for (const p of pages) {
      const back = new URL(pageHref('a.com', p.path), 'https://x').searchParams.get('path')!
      expect(findPage(pages, back)).toBe(p)
    }
    expect(findPage(pages, '/tin-tức?page=2')).toBe(pages[2])
  })
  it('đường dẫn lạ hoặc mã hóa hỏng không làm lỗi', () => {
    expect(findPage(pages, '/khong-co')).toBeUndefined()
    expect(findPage(pages, '/%E0%A4%A')).toBeUndefined()
    expect(readablePath('/%E0%A4%A')).toBe('/%E0%A4%A')
  })
})

describe('trước và sau của bản sửa', () => {
  it('tiêu đề hiện nguyên văn, loại sửa bằng nút hiện bằng lời', () => {
    expect(beforeAfter({ field: 'title', original: 'Cũ', value: 'Mới' })).toEqual({ before: 'Cũ', after: 'Mới' })
    expect(beforeAfter({ field: 'canonical', original: null, value: 'self' })).toEqual({ before: '(không có)', after: 'Trỏ về chính trang' })
  })
})
