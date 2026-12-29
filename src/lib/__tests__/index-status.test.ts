import { afterEach, describe, expect, it, vi } from 'vitest'
import { GoogleApiError, type IndexResult } from '../google/api'
import { indexBudget, pickDue, runIndexStatus, type IndexDeps, type IndexStatusRow } from '../jobs/index-status'
import { replacePageQueries } from '../jobs/sync'
import type { DataProvider } from '../providers/types'

const NOW = Date.parse('2026-12-29T00:00:00Z')
const at = (daysAgo: number) => new Date(NOW - daysAgo * 86_400_000).toISOString()
const ok: IndexResult = { verdict: 'PASS', coverageState: 'x', googleCanonical: null, userCanonical: null, lastCrawlTime: null }
const pages = (...ids: string[]) => ids.map(id => ({ site: id.split('/')[0], url: `https://${id}` }))

function deps(over: Partial<IndexDeps> & { inspect?: (siteUrl: string, url: string) => Promise<IndexResult>; noSite?: string } = {}) {
  const saved: IndexStatusRow[] = []
  const d: IndexDeps = {
    clock: () => NOW,
    runsPerCycle: 1,
    isLive: async () => true,
    loadPages: async () => pages('a.com/1', 'a.com/2', 'b.com/1'),
    loadChecked: async () => [],
    connect: async () => ({ siteFor: s => (s === over.noSite ? null : `sc-domain:${s}`), inspect: over.inspect ?? (async () => ok) }),
    save: async r => { saved.push(r) },
    ...over,
  }
  return { d, saved }
}

describe('chọn trang đến hạn', () => {
  it('bỏ trang mới hỏi trong 7 ngày; chưa hỏi đi trước, rồi lâu nhất', () => {
    const all = pages('a.com/moi', 'a.com/8', 'a.com/chua', 'a.com/30')
    const checked = [{ ...all[0], checked_at: at(6) }, { ...all[1], checked_at: at(8) }, { ...all[3], checked_at: at(30) }]
    expect(pickDue(all, checked, NOW).map(p => p.url)).toEqual(['https://a.com/chua', 'https://a.com/30', 'https://a.com/8'])
  })
})

describe('runIndexStatus', () => {
  it('hỏi và lưu từng trang', async () => {
    const { d, saved } = deps()
    expect(await runIndexStatus(d)).toEqual({ checked: 3, remaining: 0, failed: 0, noAccess: [], errors: [] })
    expect(saved[0]).toMatchObject({ verdict: 'PASS', checked_at: at(0) })
  })

  it('hết hạn mức: không ghi gì cho web đó, web khác vẫn chạy', async () => {
    const list = pages('a.com/1', 'a.com/2', 'a.com/3', 'a.com/4', 'a.com/5', 'a.com/6', 'b.com/1')
    const inspect = vi.fn(async (siteUrl: string) => {
      if (siteUrl.endsWith('a.com')) throw new GoogleApiError(429, 'quota')
      return ok
    })
    const { d, saved } = deps({ loadPages: async () => list, inspect })
    const r = await runIndexStatus(d)
    expect(saved.map(x => x.site)).toEqual(['b.com'])
    expect(r).toMatchObject({ checked: 1, remaining: 6, noAccess: [] })
    expect(inspect.mock.calls.length).toBeLessThan(list.length)
  })

  it('thiếu quyền (không có property hoặc 403) thì bỏ qua và ghi nhận', async () => {
    const none = deps({ noSite: 'a.com' })
    expect(await runIndexStatus(none.d)).toMatchObject({ checked: 1, remaining: 0, failed: 0, noAccess: ['a.com'] })
    const forbidden = deps({ inspect: async () => { throw new GoogleApiError(403, 'no permission') } })
    expect(await runIndexStatus(forbidden.d)).toMatchObject({ checked: 0, remaining: 0, noAccess: ['a.com', 'b.com'] })
    expect(forbidden.saved).toEqual([])
  })

  it('một địa chỉ bị 403 không chặn các trang còn lại của web', async () => {
    const list = pages(...Array.from({ length: 8 }, (_, i) => `a.com/${i}`))
    const { d, saved } = deps({
      loadPages: async () => list,
      inspect: async (_s, url) => { if (url.endsWith('/0')) throw new GoogleApiError(403, 'not part of this property'); return ok },
    })
    expect(await runIndexStatus(d)).toMatchObject({ checked: 7, failed: 1, remaining: 1, noAccess: [] })
    expect(saved).toHaveLength(7)
  })

  it('403 sau khi đã hỏi được vài trang: không coi là thiếu quyền, số còn lại đúng', async () => {
    const list = pages(...Array.from({ length: 12 }, (_, i) => `a.com/${i}`))
    let calls = 0
    const { d } = deps({ loadPages: async () => list, inspect: async () => { if (++calls > 2) throw new GoogleApiError(403, 'x'); return ok } })
    expect(await runIndexStatus(d)).toMatchObject({ checked: 2, failed: 10, remaining: 10, noAccess: [] })
  })

  it('địa chỉ ngoài property dạng URL thì không gọi Google', async () => {
    const inspect = vi.fn(async () => ok)
    const { d } = deps({
      loadPages: async () => [{ site: 'a.com', url: 'https://www.a.com/x' }, { site: 'a.com', url: 'https://a.com' }],
      connect: async () => ({ siteFor: () => 'https://a.com/', inspect }),
    })
    expect(await runIndexStatus(d)).toMatchObject({ checked: 1, failed: 1, remaining: 1, noAccess: [] })
    expect(inspect).toHaveBeenCalledTimes(1)
  })

  it('rải đều: mỗi lần chỉ hỏi 1/14 số trang, trang lỗi không chiếm chỗ', async () => {
    const list = pages(...Array.from({ length: 56 }, (_, i) => `a.com/${String(i).padStart(2, '0')}`))
    const { d, saved } = deps({
      runsPerCycle: undefined,
      loadPages: async () => list,
      inspect: async (_s, url) => { if (url < 'https://a.com/05') throw new TypeError('fetch failed'); return ok },
    })
    expect(await runIndexStatus(d)).toMatchObject({ checked: 4, failed: 5, remaining: 52 })
    expect(saved).toHaveLength(4)
  })

  it('lỗi mạng: giữ trạng thái cũ, trang khác vẫn hỏi', async () => {
    const { d, saved } = deps({ inspect: async (_s, url) => { if (url.endsWith('a.com/1')) throw new TypeError('fetch failed'); return ok } })
    expect(await runIndexStatus(d)).toMatchObject({ checked: 2, failed: 1, remaining: 1, errors: ['a.com: fetch failed'] })
    expect(saved.map(x => x.url)).not.toContain('https://a.com/1')
  })

  it('hết ngân sách thời gian thì không nhận trang mới', async () => {
    let now = NOW
    const list = pages(...Array.from({ length: 20 }, (_, i) => `a.com/${i}`))
    const { d } = deps({ clock: () => now, loadPages: async () => list, inspect: async () => { now += 10_000; return ok } })
    const r = await runIndexStatus(d, 30_000)
    expect(r.checked).toBeGreaterThan(0)
    expect(r.checked).toBeLessThanOrEqual(4)
    expect(r.remaining).toBe(20 - r.checked)
  })

  it('ngân sách: mặc định 45 giây, co lại khi đồng bộ lâu, không âm', () => {
    expect(indexBudget(10_000)).toBe(45_000)
    expect(indexBudget(200_000)).toBe(35_000)
    expect(indexBudget(280_000)).toBe(0)
  })

  it('số mô phỏng hoặc hết giờ thì không gọi Google', async () => {
    const connect = vi.fn()
    expect(await runIndexStatus(deps({ isLive: async () => false, connect }).d)).toHaveProperty('skipped')
    expect(await runIndexStatus(deps({ connect }).d, 0)).toHaveProperty('skipped')
    expect(connect).not.toHaveBeenCalled()
  })

  it('lỗi database hoặc kết nối: trả báo cáo, không ném', async () => {
    const r = await runIndexStatus(deps({ loadChecked: async () => { throw new Error('seo_index_status: chưa có bảng') } }).d)
    expect(r.errors).toEqual(['seo_index_status: chưa có bảng'])
    expect((await runIndexStatus(deps({ connect: async () => { throw new Error('token') } }).d)).errors).toEqual(['token'])
  })
})

describe('replacePageQueries', () => {
  function fakeSb(upsertError?: string) {
    const log: string[] = []
    const sb = {
      from: () => ({
        upsert: async (rows: object[]) => { log.push(`upsert ${rows.length}`); return { error: upsertError ? { message: upsertError } : null } },
        delete: () => ({ eq: (_c: string, id: string) => ({ lt: async (_k: string, stamp: string) => { log.push(`delete ${id} < ${stamp}`); return { error: null } } }) }),
      }),
    }
    return { sb: sb as never, log }
  }
  const provider = (rows: unknown) => ({ kind: 'live', fetchGscPageQueries: async () => rows }) as unknown as DataProvider
  const domain = { id: 'd1', hostname: 'a.com' }
  const row = { page: 'https://a.com/', query: 'q', clicks: 1, impressions: 2, ctr: 0.5, position: 1 }

  it('ghi dòng mới rồi mới xóa dòng cũ', async () => {
    const { sb, log } = fakeSb()
    expect(await replacePageQueries(sb, provider([row]), domain, 'f', 't', 's')).toBe(1)
    expect(log).toEqual(['upsert 1', 'delete d1 < s'])
  })

  it('thiếu quyền thì không đụng dữ liệu; ghi lỗi thì không xóa', async () => {
    const a = fakeSb()
    expect(await replacePageQueries(a.sb, provider(null), domain, 'f', 't', 's')).toBe(0)
    expect(a.log).toEqual([])
    const b = fakeSb('ràng buộc')
    await expect(replacePageQueries(b.sb, provider([row]), domain, 'f', 't', 's')).rejects.toThrow('ràng buộc')
    expect(b.log).toEqual(['upsert 1'])
  })
})

describe('route đồng bộ', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.resetModules() })

  it('bước index lỗi thì đồng bộ vẫn thành công', async () => {
    const broken = () => { throw new Error('database hỏng') }
    vi.doMock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ from: broken, rpc: broken }) }))
    vi.doMock('@/lib/jobs/guard', () => ({ cronGuard: () => null, json: (b: object, s = 200) => Response.json(b, { status: s }) }))
    vi.doMock('@/lib/jobs/sync', () => ({ runSync: async () => ({ kind: 'done', status: 'success', alerts: { newCritical: [] }, errors: [], pageQueryErrors: [] }) }))
    vi.doMock('@/lib/notify/email', () => ({ notifyCritical: async () => {} }))
    vi.doMock('../google/store', () => ({ loadMode: async () => 'live', loadServiceAccount: async () => null }))
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const { GET } = await import('../../app/api/cron/sync/route')
    const res = await GET(new Request('http://localhost/api/cron/sync'))
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ status: 'success', index: { checked: 0, errors: ['database hỏng'] } })
  })
})
