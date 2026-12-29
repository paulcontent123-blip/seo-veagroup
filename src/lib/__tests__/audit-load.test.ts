// Tốc độ đọc của ba trang audit một web (spec 026, mục 4.3): đếm số vòng gọi nối tiếp bằng database giả.
// Mỗi "vòng" là một đợt truy vấn đang chờ cùng lúc; hai truy vấn chạy song song chỉ tính một vòng.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { loadAudit } from '../seo/store'
import IssueDetailPage from '../../app/(dashboard)/audit/[site]/[code]/page'
import SiteAuditPage from '../../app/(dashboard)/audit/[site]/page'
import PageDetail from '../../app/(dashboard)/audit/[site]/trang/page'

type Row = Record<string, unknown>

const h = vi.hoisted(() => ({ sb: null as unknown, repo: null as unknown, session: null as unknown as () => Promise<unknown> }))
vi.mock('server-only', () => ({}))
vi.mock('next/navigation', () => ({
  notFound: () => { throw new Error('NOT_FOUND') },
  redirect: (to: string) => { throw new Error(`REDIRECT ${to}`) },
  useRouter: () => ({}),
}))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => h.sb, supabaseConfigured: () => true }))
vi.mock('@/lib/repo', () => ({ getRepo: async () => h.repo }))
vi.mock('@/lib/users/session', () => ({ getSessionProfile: () => h.session(), requireAdmin: async () => ({ ok: false, error: '' }) }))

/** Hàng đợi truy vấn: chỉ trả kết quả theo từng đợt, nên đếm được độ sâu nối tiếp. */
function rounds() {
  let waiting: (() => void)[] = []
  const log: string[][] = []
  let names: string[] = []
  const ask = <T>(name: string, answer: () => T) => new Promise<T>((resolve, reject) => {
    if (!waiting.length) setTimeout(() => {
      const batch = waiting
      log.push(names); waiting = []; names = []
      batch.forEach(run => run())
    }, 0)
    names.push(name)
    waiting.push(() => { try { resolve(answer()) } catch (e) { reject(e as Error) } })
  })
  return { ask, log }
}

const scan = (site: string, started_at: string, checks: object) => ({ site, started_at, status: 'success', pages: 1, notes: [], error: null, checks })
const seoPage = (site: string) => ({
  site, url: `https://${site}/`, path: '/', status: 200, error: null, title: 'Trang chủ', description: null, h1: [],
  canonical: null, robots: null, og_title: null, has_og_image: false, jsonld: [], images: 0, images_no_alt: 0, text_sample: 'chữ',
})
const gq = (domain_id: string, host: string, query: string, over: Row = {}) => ({
  domain_id, page: `https://${host}/`, query, clicks: 1, impressions: 10, position: '3.00', source: 'gsc', synced_at: '2026-12-28T00:00:00Z', ...over,
})

const DB: Record<string, Row[]> = {
  domains: [{ id: 'd1', hostname: 'a.com', gsc_site_url: 'x' }, { id: 'd2', hostname: 'b.com', gsc_site_url: 'y' }],
  seo_pages: [seoPage('a.com'), seoPage('b.com')],
  seo_scans: [
    scan('a.com', '2026-12-28T00:00:00Z', { sitemapSince: { 'https://a.com/': '2026-12-02T00:00:00Z' } }),
    scan('a.com', '2026-12-20T00:00:00Z', { sitemapSince: { 'https://a.com/': '2026-11-01T00:00:00Z' } }),
    scan('b.com', '2026-12-27T00:00:00Z', {}),
  ],
  gsc_page_queries: [
    gq('d1', 'a.com', 'đúng'),
    gq('d1', 'a.com', 'đợt cũ', { synced_at: '2026-12-01T00:00:00Z' }),
    gq('d1', 'a.com', 'mô phỏng', { source: 'mock' }),
    gq('d2', 'b.com', 'web khác'),
  ],
  seo_index_status: [{ site: 'a.com', url: 'https://a.com/', verdict: 'PASS', coverage_state: 'ok', google_canonical: null, user_canonical: null, last_crawl_time: null, checked_at: '2026-12-28T00:00:00Z' }],
}

function fakeDb(r: ReturnType<typeof rounds>, fail?: string) {
  return {
    from(table: string) {
      let cols = ''
      const filters: [string, unknown][] = []
      let span: [number, number] = [0, Infinity]
      const rows = () => {
        if (fail) throw new Error(fail)
        let out = DB[table] ?? []
        // Bảng domains gắn kèm qua khóa ngoại domain_id.
        if (cols.includes('domains!inner')) out = out.map(x => ({ ...x, domains: DB.domains.find(d => d.id === x.domain_id) }))
        for (const [k, v] of filters) out = out.filter(x => k.split('.').reduce<unknown>((o, part) => (o as Row | undefined)?.[part], x) === v)
        return out.slice(span[0], span[1])
      }
      const run = () => r.ask(table, () => ({ data: rows(), error: null }))
      const q = {
        select: (c: string) => { cols = c; return q },
        eq: (k: string, v: unknown) => { filters.push([k, v]); return q },
        order: () => q,
        limit: (n: number) => { span = [0, n]; return q },
        range: (from: number, to: number) => { span = [from, to + 1]; return q },
        maybeSingle: () => run().then(x => ({ data: x.data[0] ?? null, error: null })),
        then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => run().then(ok, bad),
      }
      return q
    },
  } as unknown as SupabaseClient
}

function setup(opts: { fail?: string; tasksSupported?: boolean } = {}) {
  const r = rounds()
  h.sb = fakeDb(r, opts.fail)
  h.repo = {
    tasksSupported: opts.tasksSupported ?? true,
    listDomains: () => r.ask('listDomains', () => ['a.com', 'xemtarot.com.vn'].map(hostname => ({ hostname, displayName: hostname }))),
  }
  // Phiên thật gồm hai lượt nối tiếp: getUser rồi profiles.
  h.session = async () => { await r.ask('getUser', () => null); return r.ask('profiles', () => ({ role: 'admin' })) }
  return r
}

const props = (site: string, query: Record<string, string> = {}) => ({ params: Promise.resolve({ site }), searchParams: Promise.resolve(query) })
const PAGES = {
  'tổng quan web': (site: string) => SiteAuditPage(props(site)),
  'một trang web': (site: string) => PageDetail(props(site, { path: '/' })),
  'một loại lỗi': (site: string) => IssueDetailPage({ params: Promise.resolve({ site, code: 'desc_missing' }) }),
}

describe('loadAudit', () => {
  it('chỉ một vòng gọi', async () => {
    const r = setup()
    await loadAudit(h.sb as SupabaseClient, 'a.com')
    expect(r.log).toHaveLength(1)
    expect([...r.log[0]].sort()).toEqual(['gsc_page_queries', 'seo_index_status', 'seo_pages', 'seo_scans', 'seo_speed'])
  })

  it('một web: dữ kiện của lượt quét mới nhất, từ khóa thật của đợt mới nhất, đúng web', async () => {
    setup()
    const a = await loadAudit(h.sb as SupabaseClient, 'a.com')
    expect(a.rows.map(x => x.site)).toEqual(['a.com'])
    expect([...a.siteChecks]).toEqual([['a.com', null]])
    expect((a.rows[0].page as { sitemapSince?: string }).sitemapSince).toBe('2026-12-02T00:00:00Z')
    const google = (a.rows[0].page as { google?: { index?: { verdict: string }; siteQueries: { query: string; position: number }[] } }).google
    expect(google?.index?.verdict).toBe('PASS')
    expect(google?.siteQueries.map(x => [x.query, x.position])).toEqual([['đúng', 3]])
  })

  it('mọi web: từ khóa của web nào gắn đúng web đó', async () => {
    setup()
    const all = await loadAudit(h.sb as SupabaseClient)
    const queries = all.rows.map(x => [x.site, (x.page as { google?: { siteQueries: { query: string }[] } }).google?.siteQueries.map(q => q.query)])
    expect(queries).toEqual([['a.com', ['đúng']], ['b.com', ['web khác']]])
  })
})

describe('ba trang audit của một web', () => {
  beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}) })

  for (const [name, open] of Object.entries(PAGES)) {
    // Hai vòng là của phiên đăng nhập (getUser rồi profiles); dữ liệu chỉ cần một vòng, chạy cùng lúc.
    it(`${name}: hai vòng gọi, danh sách web đọc cùng đợt đầu`, async () => {
      for (const site of ['a.com', 'xemtarot.com.vn']) {
        const r = setup()
        await open(site)
        expect(r.log).toHaveLength(2)
        expect(r.log[0]).toEqual(expect.arrayContaining(['listDomains', 'getUser', 'seo_pages', 'gsc_page_queries']))
        expect(r.log[1]).toEqual(['profiles'])
      }
    })

    it(`${name}: web không tồn tại vẫn 404, kể cả khi đọc dữ liệu lỗi`, async () => {
      setup()
      await expect(open('la.com')).rejects.toThrow('NOT_FOUND')
      setup({ fail: 'hỏng' })
      await expect(open('la.com')).rejects.toThrow('NOT_FOUND')
    })

    it(`${name}: chưa hỗ trợ thì 404 ngay, không gọi gì`, async () => {
      const r = setup({ tasksSupported: false })
      await expect(open('a.com')).rejects.toThrow('NOT_FOUND')
      expect(r.log).toEqual([])
    })
  }

  it('một trang web thiếu path: chỉ đọc danh sách web rồi chuyển hướng', async () => {
    const r = setup()
    await expect(PageDetail(props('a.com'))).rejects.toThrow('REDIRECT /audit/a.com?view=trang')
    expect(r.log).toEqual([['listDomains']])
  })
})
