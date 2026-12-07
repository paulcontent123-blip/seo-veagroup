import { createVerify, generateKeyPairSync } from 'node:crypto'
import { describe, expect, it } from 'vitest'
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
