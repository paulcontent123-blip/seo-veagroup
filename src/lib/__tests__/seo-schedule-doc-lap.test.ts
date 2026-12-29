// Test độc lập cho lịch quét SEO (thay đổi 029): kết quả mong đợi lấy từ spec mục 4 và 6, không lấy từ cách code đang chạy.
import { readFileSync } from 'node:fs'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dueSites, isOverdue, parseLastRun, parseSchedule, type ScanRef } from '../jobs/seo-schedule'
import { runScheduledScan } from '../jobs/seo-scan'

type Row = Record<string, unknown>
const h = vi.hoisted(() => ({
  runScan: vi.fn(), runWithAuto: vi.fn(), crawlSite: vi.fn(), audit: vi.fn(),
  requireAdmin: vi.fn(), createClient: vi.fn(), adminClient: vi.fn(),
}))
vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('../seo/store', async orig => ({ ...await orig<typeof import('../seo/store')>(), runScan: h.runScan }))
vi.mock('../seo/autorun-io', async orig => ({ ...await orig<typeof import('../seo/autorun-io')>(), runWithAuto: h.runWithAuto }))
vi.mock('../seo/crawl', () => ({ crawlSite: h.crawlSite }))
vi.mock('../seo/tracking-io', () => ({ recordTracking: async () => {} }))
vi.mock('@/lib/users/admin-api', () => ({ writeAuditLog: h.audit }))
vi.mock('@/lib/users/session', () => ({ requireAdmin: h.requireAdmin }))
vi.mock('@/lib/supabase/server', () => ({ createClient: h.createClient }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: h.adminClient }))

const HOUR = 3_600_000, DAY = 24 * HOUR
/** 02:00:00 ngày 29/12/2026 giờ Việt Nam. */
const NIGHT = Date.parse('2026-12-28T19:00:00Z')
const iso = (ms: number) => new Date(ms).toISOString()

/** DB giả trong bộ nhớ, đủ cho các truy vấn mà lịch quét dùng. */
function fakeDb(seed: Record<string, Row[]> = {}, errors: Record<string, string> = {}) {
  const tables: Record<string, Row[]> = structuredClone(seed)
  const writes: { table: string; op: string; payload: unknown }[] = []
  let id = 0
  const from = (table: string) => {
    const rows = (tables[table] ??= [])
    const filters: ((r: Row) => boolean)[] = []
    let op = 'select', payload: unknown, one = false, head = false
    const q = {
      select(_c?: string, o?: { head?: boolean }) { head = !!o?.head; return q },
      insert(p: Row | Row[]) { op = 'insert'; payload = p; return q },
      update(p: Row) { op = 'update'; payload = p; return q },
      upsert(p: Row | Row[]) { op = 'upsert'; payload = p; return q },
      delete() { op = 'delete'; return q },
      eq(c: string, v: unknown) { filters.push(r => r[c] === v); return q },
      neq(c: string, v: unknown) { filters.push(r => (typeof r[c] === 'object' ? JSON.stringify(r[c]) : r[c]) !== v); return q },
      in(c: string, v: unknown[]) { filters.push(r => v.includes(r[c])); return q },
      gte(c: string, v: string) { filters.push(r => String(r[c] ?? '') >= v); return q },
      lt(c: string, v: string) { filters.push(r => String(r[c] ?? '') < v); return q },
      order() { return q },
      limit() { return q },
      single() { one = true; return q },
      maybeSingle() { one = true; return q },
      then(ok: (v: unknown) => unknown, fail?: (e: unknown) => unknown) {
        const run = () => {
          if (errors[table]) return { data: null, error: { message: errors[table] } }
          if (op !== 'select') writes.push({ table, op, payload })
          let hit = rows.filter(r => filters.every(f => f(r)))
          if (op === 'insert') { hit = [payload].flat().map(p => ({ id: `id${++id}`, started_at: iso(Date.now()), ...(p as Row) })); rows.push(...hit) }
          if (op === 'update') hit.forEach(r => Object.assign(r, payload as Row))
          if (op === 'upsert') for (const p of [payload].flat() as Row[]) {
            const old = 'key' in p ? rows.find(r => r.key === p.key) : undefined
            if (old) Object.assign(old, p); else rows.push({ ...p })
          }
          if (op === 'delete') hit.forEach(r => rows.splice(rows.indexOf(r), 1))
          return { data: one ? hit[0] ?? null : hit, count: head ? hit.length : null, error: null }
        }
        return Promise.resolve(run()).then(ok, fail)
      },
    }
    return q
  }
  return { sb: { from } as unknown as SupabaseClient, tables, writes }
}

const domains = (...names: string[]) => names.map(hostname => ({ hostname, status: 'active' }))
const setting = (key: string, value: unknown) => ({ key, value })
const lastRunOf = (db: ReturnType<typeof fakeDb>) => db.tables.app_settings.find(r => r.key === 'seo_scan_last_run')?.value as
  { checkedAt: string; batch: { scanned: number; due: number; left: number; failed: { site: string }[] } | null }

/** Đồng hồ giả và lượt quét giả: ghi một dòng seo_scans như lượt quét thật, mất `step` ms mỗi web. */
function rig(db: ReturnType<typeof fakeDb>, step = 1000, broken: string[] = []) {
  const clock = { t: NIGHT }
  const scanned: string[] = []
  h.runScan.mockImplementation(async (_sb: unknown, site: string) => {
    scanned.push(site)
    const startedAt = iso(clock.t)
    clock.t += step
    const failed = broken.includes(site)
    ;(db.tables.seo_scans ??= []).push({ site, started_at: startedAt, status: failed ? 'failed' : 'success' })
    return failed ? { error: 'Không truy cập được trang chủ' } : { pages: 3 }
  })
  return { clock, scanned, now: () => clock.t }
}

beforeEach(async () => {
  // Mặc định đi đường tự sửa THẬT (lượt quét và DB là giả); đặt lại mỗi test vì restoreAllMocks xóa cài đặt.
  const real = await vi.importActual<typeof import('../seo/autorun-io')>('../seo/autorun-io')
  h.runWithAuto.mockReset().mockImplementation(real.runWithAuto)
  h.runScan.mockReset(); h.crawlSite.mockReset(); h.audit.mockReset()
  h.requireAdmin.mockReset(); h.createClient.mockReset(); h.adminClient.mockReset()
})
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks() })

describe('mốc đến hạn theo đêm giờ Việt Nam (lịch 19:00 UTC)', () => {
  // Lượt trước bắt đầu 02:00:40 ngày 29/12 giờ Việt Nam, tức vẫn là ngày 28/12 theo UTC.
  const prev: ScanRef = { site: 'a', startedAt: '2026-12-28T19:00:40+00:00', status: 'success' }
  const nightsDue = (every: 3 | 7, ref: ScanRef) => Array.from({ length: 9 }, (_, i) => i + 1)
    .find(n => dueSites(['a'], [ref], { everyDays: every, paused: false, autoFix: false }, NIGHT + n * DAY + 2000).length)

  it.each([3, 7] as const)('chu kỳ %i ngày: đến hạn đúng đêm thứ đó, không sớm không muộn (qua giao năm)', every => {
    expect(nightsDue(every, prev)).toBe(every)
  })
  it('cùng một thời điểm ghi theo +07:00 hay UTC cho cùng kết quả', () => {
    expect(nightsDue(3, { ...prev, startedAt: '2026-12-29T02:00:40+07:00' })).toBe(3)
  })
  it('quét tay ngay trước giờ lịch (01:55 giờ Việt Nam) thì đêm đó không quét lại', () => {
    const manual = { site: 'a', startedAt: '2026-12-29T01:55:00+07:00', status: 'success' }
    expect(dueSites(['a'], [manual], parseSchedule(undefined), NIGHT)).toEqual([])
  })
  it('lượt đang chạy đúng 15 phút không còn chặn; kém 1 giây vẫn chặn', () => {
    const running = (ago: number) => [{ site: 'a', startedAt: iso(NIGHT - ago), status: 'running' }]
    expect(dueSites(['a'], running(15 * 60_000 - 1000), parseSchedule(undefined), NIGHT)).toEqual([])
    expect(dueSites(['a'], running(15 * 60_000), parseSchedule(undefined), NIGHT)).toEqual(['a'])
  })
})

describe('cả đợt với DB giả', () => {
  const names = Array.from({ length: 15 }, (_, i) => `w${String(i).padStart(2, '0')}.com`)

  it('đợt đầu quét đủ 15 web, không quét web lưu trữ; chạy lại ngay thì không web nào', async () => {
    const db = fakeDb({ domains: [...domains(...names), { hostname: 'cu.com', status: 'archived' }] })
    const r = rig(db)
    const first = await runScheduledScan(db.sb, r.now)
    expect(first.batch).toMatchObject({ due: 15, scanned: 15, left: 0, failed: [] })
    expect(r.scanned).toEqual(names)
    expect((await runScheduledScan(db.sb, r.now)).batch).toBeNull()
    expect(r.scanned).toHaveLength(15)
    expect(lastRunOf(db).batch).toMatchObject({ scanned: 15 })
  })

  it('một web hỏng: web khác vẫn quét, có nêu tên; đêm sau chỉ thử lại web hỏng', async () => {
    const db = fakeDb({ domains: domains('a.com', 'b.com', 'c.com') })
    const r = rig(db, 1000, ['b.com'])
    expect((await runScheduledScan(db.sb, r.now)).batch).toMatchObject({ scanned: 2, failed: [{ site: 'b.com' }] })
    r.clock.t = NIGHT + DAY
    r.scanned.length = 0
    await runScheduledScan(db.sb, r.now)
    expect(r.scanned).toEqual(['b.com'])
  })

  it('lượt quét ném lỗi ở web đầu không dừng đợt, kết quả vẫn được lưu', async () => {
    const db = fakeDb({ domains: domains('a.com', 'b.com') })
    h.runScan.mockRejectedValueOnce(new Error('mạng đứt')).mockResolvedValue({ pages: 1 })
    await runScheduledScan(db.sb, () => NIGHT)
    expect(lastRunOf(db).batch).toMatchObject({ scanned: 1, failed: [{ site: 'a.com', error: 'mạng đứt' }] })
  })

  it('còn dưới 200 giây thì nhận thêm web, đúng 200 giây thì dừng; web còn lại chạy đêm sau', async () => {
    const db = fakeDb({ domains: domains('a.com', 'b.com', 'c.com', 'd.com') })
    const r = rig(db, 100_000)
    expect((await runScheduledScan(db.sb, r.now)).batch).toMatchObject({ due: 4, scanned: 2, left: 2 })
    r.clock.t = NIGHT + DAY
    r.scanned.length = 0
    await runScheduledScan(db.sb, r.now)
    expect(r.scanned).toEqual(['c.com', 'd.com'])
  })

  it('bật tự sửa: web bắt đầu trước giây 120 được đi đường tự sửa, sau đó chỉ quét; không có người thực hiện', async () => {
    const db = fakeDb({ domains: domains('a.com', 'b.com', 'c.com'), app_settings: [setting('seo_scan_schedule', { autoFix: true })] })
    const r = rig(db, 119_999)
    await runScheduledScan(db.sb, r.now)
    expect(h.runWithAuto.mock.calls.map(c => [c[1], c[2]])).toEqual([['a.com', null], ['b.com', null]])
    expect(r.scanned).toEqual(['a.com', 'b.com'])   // c.com bắt đầu ở giây 239: quá 200, để đêm sau
  })

  it('quá 120 giây: web còn lại chỉ quét, không gọi tự sửa', async () => {
    const db = fakeDb({ domains: domains('a.com', 'b.com'), app_settings: [setting('seo_scan_schedule', { autoFix: true })] })
    const r = rig(db, 121_000)
    await runScheduledScan(db.sb, r.now)
    expect(h.runWithAuto.mock.calls.map(c => c[1])).toEqual(['a.com'])
    expect(r.scanned).toEqual(['a.com', 'b.com'])
  })

  it.each([
    ['chưa có cài đặt', undefined], ['chuỗi rác', 'bật'], ['mảng', [true]], ['autoFix dạng chữ', { autoFix: 'true' }], ['autoFix số 1', { autoFix: 1 }], ['null', null],
  ])('lịch mặc định hoặc hỏng (%s): web đang bật Tự sửa vẫn chỉ được quét', async (_n, value) => {
    const db = fakeDb({
      domains: domains('a.com'),
      app_settings: [setting('seo_auto_fix:a.com', { enabledAt: iso(NIGHT - DAY) }), ...(value === undefined ? [] : [setting('seo_scan_schedule', value)])],
    })
    const r = rig(db)
    await runScheduledScan(db.sb, r.now)
    expect(r.scanned).toEqual(['a.com'])
    expect(h.runWithAuto).not.toHaveBeenCalled()
    expect(db.writes.filter(w => w.table === 'seo_overrides')).toEqual([])
  })

  it('lịch cho tự sửa nhưng web tắt Tự sửa: không ghi bản sửa nào', async () => {
    const db = fakeDb({ domains: domains('a.com'), app_settings: [setting('seo_scan_schedule', { autoFix: true }), setting('seo_auto_fix:a.com', { enabledAt: null })] })
    const r = rig(db)
    await runScheduledScan(db.sb, r.now)
    expect(r.scanned).toEqual(['a.com'])
    expect(db.writes.filter(w => w.table === 'seo_overrides')).toEqual([])
    expect(h.audit).not.toHaveBeenCalled()
  })

  it.each(['app_settings', 'domains', 'seo_scans'])('đọc bảng %s lỗi: không quét mù bằng cài đặt mặc định, không ghi đã chạy', async table => {
    const db = fakeDb({ domains: domains('a.com') }, { [table]: 'mất kết nối' })
    await expect(runScheduledScan(db.sb, () => NIGHT)).rejects.toThrow('mất kết nối')
    expect(h.runScan).not.toHaveBeenCalled()
    expect(db.writes).toEqual([])
  })
})

describe('route cron', () => {
  const secret = 's'.repeat(40)
  const env = (cron = secret) => {
    vi.stubEnv('CRON_SECRET', cron); vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://x.invalid'); vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'k')
    vi.stubEnv('RESEND_API_KEY', 'gia'); vi.stubEnv('ALERT_EMAIL_FROM', 'bot@example.com')
  }
  const call = async (token = secret) => (await import('../../app/api/cron/seo-scan/route'))
    .GET(new Request('https://a.invalid/api/cron/seo-scan', { headers: { authorization: `Bearer ${token}` } }))

  it('server chưa có CRON_SECRET: từ chối, không tạo client service role', async () => {
    env('')
    expect((await call('')).status).toBeGreaterThanOrEqual(401)
    expect(h.adminClient).not.toHaveBeenCalled()
  })
  it('lỗi DB trả 500 và không lộ chi tiết', async () => {
    env()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    h.adminClient.mockReturnValue(fakeDb({}, { app_settings: 'mat-khau-noi-bo' }).sb)
    const res = await call()
    expect(res.status).toBe(500)
    expect(await res.text()).not.toContain('mat-khau-noi-bo')
  })
  it.each([['gửi được', false], ['dịch vụ thư sập', true]])('chặn an toàn kích hoạt: gửi email cho người nhận cảnh báo (%s), đợt vẫn 200', async (_n, down) => {
    env()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const db = fakeDb({ domains: domains('a.com'), app_settings: [setting('seo_scan_schedule', { autoFix: true }), setting('alert_email', { enabled: true, recipients: ['admin@example.com'] })] })
    const { EMAIL_SETTING_KEY } = await import('../notify/email')
    db.tables.app_settings[1].key = EMAIL_SETTING_KEY
    h.adminClient.mockReturnValue(db.sb)
    h.runWithAuto.mockResolvedValueOnce({ pages: 3, fixed: 0, reverted: true, note: 'trang noindex' })
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => { if (down) throw new Error('sập'); return new Response('{}') })
    const res = await call()
    expect(res.status).toBe(200)
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(String(fetchSpy.mock.calls[0][1]?.body)).toContain('a.com: trang noindex')
  })
})

describe('đổi lịch ở Settings (NT-4)', () => {
  const save = async (fields: Record<string, string>) => {
    const fd = new FormData()
    for (const [k, v] of Object.entries(fields)) fd.set(k, v)
    return (await import('../../app/(dashboard)/settings/actions')).saveScanSchedule(null, fd)
  }
  const admin = () => h.requireAdmin.mockResolvedValue({ ok: true, me: { userId: 'u1' } })

  it('viewer hoặc người chưa đăng nhập bị từ chối trước khi chạm DB', async () => {
    h.requireAdmin.mockResolvedValue({ ok: false, error: 'Không có quyền' })
    expect(await save({ cycle: '7', autoFix: 'on' })).toEqual({ error: 'Không có quyền' })
    expect(h.createClient).not.toHaveBeenCalled()
    expect(h.audit).not.toHaveBeenCalled()
  })
  it.each(['', '1', '30', 'PAUSE'])('chu kỳ "%s" bị từ chối, không ghi', async cycle => {
    admin()
    expect(await save({ cycle })).toHaveProperty('error')
    expect(h.createClient).not.toHaveBeenCalled()
  })
  it('tạm dừng giữ chu kỳ cũ; bỏ ô tự sửa thì tắt; có nhật ký đúng người', async () => {
    admin()
    const db = fakeDb({ app_settings: [setting('seo_scan_schedule', { everyDays: 7, paused: false, autoFix: true })] })
    h.createClient.mockResolvedValue(db.sb)
    expect(await save({ cycle: 'pause' })).toHaveProperty('ok')
    expect(db.tables.app_settings[0].value).toEqual({ everyDays: 7, paused: true, autoFix: false })
    expect(h.audit.mock.calls[0][0]).toBe('u1')
  })
  it('DB từ chối ghi thì báo lỗi, không ghi nhật ký thành công', async () => {
    admin()
    h.createClient.mockResolvedValue(fakeDb({}, { app_settings: 'RLS' }).sb)
    expect(await save({ cycle: '3' })).toEqual({ error: 'RLS' })
    expect(h.audit).not.toHaveBeenCalled()
  })
})

describe('dòng kết quả ở trang Audit', () => {
  const render = async (value: unknown, now = NIGHT, paused = false) => {
    const { ScanRunLine } = await import('../../app/(dashboard)/audit/ScanRunLine')
    return renderToStaticMarkup(createElement(ScanRunLine, { schedule: { everyDays: 3, paused, autoFix: false }, last: parseLastRun(value), now }))
      .replace(/<!-- -->/g, '').replace(/<[^>]+>/g, '')
  }
  const batch = { at: '2026-12-28T19:01:00Z', due: 15, scanned: 14, failed: [{ site: 'x.com', error: '<b>timeout</b>' }], left: 0, opened: 3, fixed: 5, reopened: 1, autoFixed: 0, reverted: [] }

  it('giờ Việt Nam, số web, số lỗi, tên web hỏng; lỗi hiện như chữ thường', async () => {
    const text = await render({ checkedAt: batch.at, batch })
    expect(text).toMatch(/02:01.*29\/12\/2026/)
    expect(text).toContain('14/15 web')
    expect(text).toContain('3 lỗi mới, 5 đã sửa, 1 quay lại')
    expect(text).toContain('x.com (&lt;b&gt;timeout&lt;/b&gt;)')
  })
  it('quá 2 ngày không chạy thì cảnh báo; đúng 2 ngày hoặc đang tạm dừng thì chưa', async () => {
    const value = { checkedAt: iso(NIGHT), batch: null }
    expect(await render(value, NIGHT + 2 * DAY + 1)).toContain('đã ngừng chạy')
    expect(await render(value, NIGHT + 2 * DAY)).not.toContain('đã ngừng chạy')
    expect(await render(value, NIGHT + 9 * DAY, true)).not.toContain('đã ngừng chạy')
    expect(isOverdue(parseLastRun(value), parseSchedule('hỏng'), NIGHT + 3 * DAY)).toBe(true)
  })
  it.each([['{}', {}], ['mảng', []], ['thiếu danh sách', { at: batch.at, scanned: 1, due: 1 }]])('kết quả đợt lưu bị hỏng (%s) không làm sập trang Audit', async (_n, broken) => {
    await expect(render({ checkedAt: iso(NIGHT), batch: broken })).resolves.toContain('Quét tự động')
  })
})

describe('dọn dữ kiện lượt cũ (spec 4.5)', () => {
  const seed = () => fakeDb({ seo_scans: [
    { id: 'cu', site: 'a.com', started_at: '2026-12-01T00:00:00Z', status: 'success', pages: 4, checks: { site: 1 } },
    { id: 'khac', site: 'b.com', started_at: '2026-12-01T00:00:00Z', status: 'success', pages: 4, checks: { site: 1 } },
  ] })
  const realScan = async (db: ReturnType<typeof fakeDb>) => (await vi.importActual<typeof import('../seo/store')>('../seo/store')).runScan(db.sb, 'a.com', null)

  it('quét thành công: xóa checks cũ của đúng web đó, giữ dòng lịch sử', async () => {
    const db = seed()
    h.crawlSite.mockResolvedValue({ pages: [], notes: [], site: {} })
    await realScan(db)
    expect(db.tables.seo_scans[0]).toMatchObject({ checks: {}, pages: 4, status: 'success' })
    expect(db.tables.seo_scans[1].checks).toEqual({ site: 1 })
    expect(db.tables.seo_scans).toHaveLength(3)
  })
  it('quét hỏng: không xóa gì của lượt cũ', async () => {
    const db = seed()
    h.crawlSite.mockRejectedValue(new Error('timeout'))
    expect(await realScan(db)).toEqual({ error: 'timeout' })
    expect(db.tables.seo_scans[0].checks).toEqual({ site: 1 })
  })
})

describe('migration lịch', () => {
  it('gọi đúng route mỗi đêm lúc 02:00 giờ Việt Nam, không chứa địa chỉ hay mã bí mật', () => {
    const sql = readFileSync('supabase/migrations/20261229000001_seo_scan_schedule.sql', 'utf8').replace(/--.*$/gm, '')
    const [, min, hour, rest] = /'(\d+) (\d+) (\* \* \*)'/.exec(sql)!
    expect([(Number(hour) + 7) % 24, Number(min), rest]).toEqual([2, 0, '* * *'])
    expect(sql).toContain("call_app_cron('/api/cron/seo-scan')")
    expect(sql).not.toMatch(/https?:|Bearer/i)
  })
})
