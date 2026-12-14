import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { DomainTable } from '@/components/DomainTable'
import { sortByConnection, type DomainRow } from '../views'

const row = (name: string, o: { clicks?: number; sessions?: number | null; hasData?: boolean; unreachable?: boolean } = {}): DomainRow => {
  const sum = { days: o.hasData ? 28 : 0, clicks: o.clicks ?? 0, impressions: 0, ctr: 0, position: 0 }
  return {
    domain: { hostname: `${name}.vn`, displayName: name, groupSlug: 'g', groupName: 'G', deployedOverride: null },
    cur: sum, prev: sum, clicksDelta: null, hasData: o.hasData ?? false, sessions: o.sessions ?? null, users: null,
    deployed: false, unreachable: o.unreachable ?? false,
  }
}
const rows = [
  row('A-chua', { unreachable: true }),
  row('B-ga4', { sessions: 10 }),
  row('C-it', { hasData: true, sessions: 5, clicks: 1 }),
  row('D-chua'),
  row('E-nhieu', { hasData: true, sessions: 2, clicks: 9 }),
  row('G-gsc', { hasData: true, clicks: 100 }),
  row('F-ga4', { sessions: 50 }),
]

describe('danh sách domain', () => {
  it('xếp Đã kết nối → Chỉ GSC → Chỉ GA4 → Chưa kết nối', () => {
    expect(sortByConnection(rows).map(r => r.domain.displayName)).toEqual(['E-nhieu', 'C-it', 'G-gsc', 'F-ga4', 'B-ga4', 'D-chua', 'A-chua'])
  })
  it('mỗi nhóm có một tiêu đề kèm số lượng; bảng thường thì không', () => {
    const grouped = renderToStaticMarkup(createElement(DomainTable, { rows, grouped: true }))
    expect([...grouped.matchAll(/scope="colgroup"[^>]*>(.*?)<\/th>/g)].map(m => m[1].replace(/<!-- -->/g, ''))).toEqual(['Đã kết nối (2)', 'Chỉ GSC (1)', 'Chỉ GA4 (2)', 'Chưa kết nối (2)'])
    expect(renderToStaticMarkup(createElement(DomainTable, { rows }))).not.toContain('colgroup')
  })
})
