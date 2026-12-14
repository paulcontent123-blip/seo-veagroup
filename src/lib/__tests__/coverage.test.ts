import { describe, expect, it } from 'vitest'
import { checkCoverage } from '../google/coverage'

/** Máy chủ Google giả: `gsc:trong` không có dòng, `gsc:loi` trả 403; property '1' có số, '2' sai tên miền, '3' trống. */
const fetchImpl = (async (u: RequestInfo | URL, init?: RequestInit) => {
  const url = decodeURIComponent(String(u))
  const body = JSON.parse(String(init?.body ?? '{}'))
  if (url.includes('searchAnalytics')) {
    if (url.includes('loi')) return Response.json({ error: { message: 'no permission' } }, { status: 403 })
    return Response.json({ rows: url.includes('trong') ? [] : [{ keys: ['2026-12-01'] }, { keys: ['2026-12-02'] }] })
  }
  const property = /properties\/(\d)/.exec(url)![1]
  if (body.dimensions[0].name === 'hostName') {
    return Response.json({ rows: property === '2' ? [{ dimensionValues: [{ value: 'khac.com' }] }] : [] })
  }
  return Response.json({ rows: property === '1' ? [{ dimensionValues: [{ value: '20261201' }], metricValues: [{ value: '7' }] }] : [] })
}) as typeof fetch

describe('checkCoverage', () => {
  it('phân biệt từng lý do thiếu số, lỗi một domain không lan sang domain khác', async () => {
    const rows = await checkCoverage({ token: 't', fetchImpl }, [
      { hostname: 'du.com', gscSite: 'gsc:du', ga4Property: '1' },
      { hostname: 'sai.com', gscSite: 'gsc:trong', ga4Property: '2' },
      { hostname: 'loi.com', gscSite: 'gsc:loi', ga4Property: '3' },
      { hostname: 'chua.com', gscSite: null, ga4Property: null },
    ], '2026-12-11')
    expect(rows.map(r => [r.hostname, r.gsc, r.ga4])).toEqual([
      ['du.com', { status: 'ok', days: 2 }, { status: 'ok', sessions: 7 }],
      ['sai.com', { status: 'empty' }, { status: 'no_sessions', hosts: ['khac.com'] }],
      ['loi.com', { status: 'error', detail: 'Google API 403: no permission' }, { status: 'no_sessions', hosts: [] }],
      ['chua.com', { status: 'no_access' }, { status: 'unmapped' }],
    ])
  })
})
