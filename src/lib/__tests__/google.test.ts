import { createVerify, generateKeyPairSync } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { inspectUrl } from '../google/api'
import { getAccessToken, parseServiceAccount, signJwt } from '../google/auth'
import { createLiveProvider, matchGscSite } from '../providers/live'

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' },
})
const sa = { client_email: 'seo@du-an.iam.gserviceaccount.com', private_key: privateKey }
const json = (o: object = {}) => JSON.stringify({ type: 'service_account', ...sa, token_uri: 'https://ke-xau.example/token', ...o })

describe('service account', () => {
  it('nhận file đúng, từ chối file sai', () => {
    expect(parseServiceAccount(json())).toEqual({ value: sa })
    for (const bad of ['abc', '{}', json({ type: 'authorized_user' }), json({ client_email: 'a@gmail.com' }), json({ private_key: 'x' })]) {
      expect(parseServiceAccount(bad)).toHaveProperty('error')
    }
  })
  it('JWT ký đúng bằng RS256, quyền chỉ đọc', () => {
    const [h, p, s] = signJwt(sa, ['x'], 1000).split('.')
    expect(createVerify('RSA-SHA256').update(`${h}.${p}`).verify(publicKey, Buffer.from(s, 'base64url'))).toBe(true)
    expect(JSON.parse(Buffer.from(p, 'base64url').toString())).toMatchObject({ iss: sa.client_email, iat: 1000, exp: 4600, aud: 'https://oauth2.googleapis.com/token' })
  })
  it('luôn gửi tới máy chủ Google, bỏ qua token_uri trong file', async () => {
    let target = ''
    const f = (async (u: RequestInfo | URL) => { target = String(u); return new Response('{"access_token":"t"}') }) as typeof fetch
    expect(await getAccessToken(sa, f)).toBe('t')
    expect(target).toBe('https://oauth2.googleapis.com/token')
  })
})

describe('matchGscSite', () => {
  it('ưu tiên property đã cấu hình, rồi domain property, rồi URL', () => {
    const have = new Set(['https://www.a.com/', 'sc-domain:a.com'])
    expect(matchGscSite('a.com', 'https://www.a.com/', have)).toBe('https://www.a.com/')
    expect(matchGscSite('a.com', null, have)).toBe('sc-domain:a.com')
    expect(matchGscSite('b.com', 'sc-domain:b.com', have)).toBeNull()
  })
})

describe('inspectUrl', () => {
  const client = (res: () => Response, seen: { url?: string; body?: unknown; calls: number } = { calls: 0 }) => ({
    token: 't',
    fetchImpl: (async (u: RequestInfo | URL, init?: RequestInit) => {
      seen.calls++; seen.url = String(u); seen.body = JSON.parse(String(init?.body))
      return res()
    }) as typeof fetch,
  })

  it('gọi URL Inspection API và đọc kết quả', async () => {
    const seen: { url?: string; body?: unknown; calls: number } = { calls: 0 }
    const c = client(() => Response.json({ inspectionResult: { indexStatusResult: { verdict: 'NEUTRAL', coverageState: 'Chưa index', lastCrawlTime: '2026-12-20T01:02:03Z' } } }), seen)
    expect(await inspectUrl(c, 'sc-domain:a.com', 'https://a.com/')).toEqual({
      verdict: 'NEUTRAL', coverageState: 'Chưa index', googleCanonical: null, userCanonical: null, lastCrawlTime: '2026-12-20T01:02:03Z',
    })
    expect(seen.url).toBe('https://searchconsole.googleapis.com/v1/urlInspection/index:inspect')
    expect(seen.body).toMatchObject({ inspectionUrl: 'https://a.com/', siteUrl: 'sc-domain:a.com' })
  })
  it('hết hạn mức: ném lỗi kèm mã, không tự thử lại', async () => {
    const seen = { calls: 0 }
    const c = client(() => Response.json({ error: { message: 'quota' } }, { status: 429 }), seen)
    await expect(inspectUrl(c, 's', 'u')).rejects.toMatchObject({ status: 429 })
    expect(seen.calls).toBe(1)
  })
  it('trả lời thiếu kết luận thì ném lỗi, không đoán', async () => {
    for (const body of [{}, { inspectionResult: { indexStatusResult: { verdict: 'VERDICT_UNSPECIFIED' } } }]) {
      await expect(inspectUrl(client(() => Response.json(body)), 's', 'u')).rejects.toThrow('không đúng dạng')
    }
  })
})

describe('LiveProvider: từ khóa theo trang', () => {
  const provider = (rows: object[]) => createLiveProvider(
    { token: 't', fetchImpl: (async () => Response.json({ rows })) as typeof fetch },
    { gscSite: new Map([['a.com', 'sc-domain:a.com']]), ga4Property: new Map() })
  const row = { keys: ['k', 'https://a.com/x'], clicks: 3, impressions: 10, ctr: 0.3, position: 4.567 }

  it('chuẩn hóa và bỏ dòng trùng khóa', async () => {
    expect(await provider([row, row]).fetchGscPageQueries('a.com', 'f', 't'))
      .toEqual([{ query: 'k', page: 'https://a.com/x', clicks: 3, impressions: 10, ctr: 0.3, position: 4.57 }])
  })
  it('chưa có quyền → null; dữ liệu sai dạng → ném lỗi', async () => {
    expect(await provider([row]).fetchGscPageQueries('b.com', 'f', 't')).toBeNull()
    await expect(provider([{ keys: ['k'] }]).fetchGscPageQueries('a.com', 'f', 't')).rejects.toThrow()
  })
})

describe('LiveProvider', () => {
  const f = (async (u: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? '{}'))
    if (String(u).includes('searchAnalytics')) {
      const rows = body.dimensions.length === 1
        ? [{ keys: ['2026-12-01'], clicks: 12, impressions: 300, ctr: 0.04, position: 7.456 }]
        : [['k1', 1], ['k2', 9], ['k3', 5]].map(([q, c]) => ({ keys: ['2026-12-01', q], clicks: c, impressions: 100, ctr: 0.01, position: 3 }))
      return Response.json({ rows })
    }
    return Response.json({ rows: [{ dimensionValues: [{ value: '20261201' }], metricValues: [10, 8, 9, 11, 0.7, 65.4321].map(v => ({ value: String(v) })) }] })
  }) as typeof fetch
  const p = createLiveProvider({ token: 't', fetchImpl: f }, { gscSite: new Map([['a.com', 'sc-domain:a.com']]), ga4Property: new Map([['a.com', '123456']]) })

  it('chuẩn hóa số GSC và giữ top từ khóa mỗi ngày', async () => {
    expect(await p.fetchGscDaily('a.com', '2026-12-01', '2026-12-01')).toEqual([{ hostname: 'a.com', date: '2026-12-01', clicks: 12, impressions: 300, ctr: 0.04, position: 7.46 }])
    expect((await p.fetchGscQueries('a.com', '2026-12-01', '2026-12-01', 2)).map(r => r.query)).toEqual(['k2', 'k3'])
  })
  it('GA4: đổi ngày, kẹp số lệch cho khớp ràng buộc DB', async () => {
    const [r] = await p.fetchGa4Daily('a.com', '2026-12-01', '2026-12-01')
    expect(r).toMatchObject({ date: '2026-12-01', sessions: 10, totalUsers: 8, newUsers: 8, engagedSessions: 10, avgSessionDuration: 65.43 })
  })
  it('domain chưa cấp quyền → không có dòng nào (không giả số)', async () => {
    expect(await p.fetchGscDaily('b.com', '2026-12-01', '2026-12-01')).toEqual([])
    expect(await p.fetchGa4Daily('b.com', '2026-12-01', '2026-12-01')).toEqual([])
  })
})
