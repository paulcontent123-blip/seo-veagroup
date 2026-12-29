import { describe, expect, it } from 'vitest'
import type { AutoFix, OverrideHistory } from '../seo/auto'
import {
  AUTO_RUN_CAP, AUTO_TIME_LIMIT_MS, autoKeyFor, capAutoFixes, detectRegression, parseAutoSetting, previewAutoFixes, runAutoCycle,
  type AutoDeps, type AutoSetting, type AutoStore, type LastRun,
} from '../seo/autorun'
import type { Issue, IssueCode } from '../seo/rules'

const SITE = 'bookingkoc.com.vn'
const ENABLED = '2026-12-28T05:00:00Z'
const issue = (code: IssueCode, path: string): Issue => ({ code, severity: 'medium', url: `https://${SITE}${path}`, path, message: code, current: null })
const missing = (n: number) => Array.from({ length: n }, (_, i) => issue('canonical_missing', `/p${i + 1}`))

describe('khóa cài đặt và đọc cài đặt', () => {
  it('site mẫu giữ khóa cũ, web thật có khóa riêng theo tên', () => {
    expect(autoKeyFor('demo')).toBe('seo_auto_fix_demo')
    expect(autoKeyFor(SITE)).toBe(`seo_auto_fix:${SITE}`)
  })
  it('đọc giá trị hỏng hoặc trống thì coi như tắt', () => {
    expect(parseAutoSetting(null)).toEqual({ enabledAt: null, lastRun: null })
    expect(parseAutoSetting({ enabledAt: 5, lastRun: 'x' })).toEqual({ enabledAt: null, lastRun: null })
    expect(parseAutoSetting({ enabledAt: ENABLED, lastRun: { at: 'a', fixed: 2 } }).enabledAt).toBe(ENABLED)
  })
})

describe('capAutoFixes: tối đa 25 trang mỗi lượt', () => {
  const fixes = (n: number): AutoFix[] => Array.from({ length: n }, (_, i) => ({ path: `/p${i}`, field: 'canonical', value: 'self' }))
  it('đúng 25 thì lấy hết', () => expect(capAutoFixes(fixes(25))).toMatchObject({ remaining: 0, take: expect.any(Array) }))
  it('30 trang thì lấy 25, còn 5 cho lượt sau, giữ thứ tự', () => {
    const r = capAutoFixes(fixes(30))
    expect(r.take).toHaveLength(AUTO_RUN_CAP)
    expect(r.remaining).toBe(5)
    expect(r.take[0].path).toBe('/p0')
  })
})

describe('detectRegression: chặn an toàn', () => {
  it('lỗi nặng mới ở trang vừa sửa thì chặn', () => {
    const r = detectRegression([], [issue('http_error', '/a')], ['/a', '/b'])
    expect(r.regressed).toBe(true)
    expect(r.paths).toEqual(['/a'])
  })
  it('chặn với noindex, lỗi máy chủ và mất tiêu đề', () => {
    for (const code of ['noindex', 'server_error', 'title_missing'] as const) expect(detectRegression([], [issue(code, '/a')], ['/a']).regressed, code).toBe(true)
  })
  it('lỗi đã có từ trước không tính', () => {
    expect(detectRegression([issue('http_error', '/a')], [issue('http_error', '/a')], ['/a']).regressed).toBe(false)
  })
  it('lỗi mới ở trang KHÔNG sửa không tính', () => {
    expect(detectRegression([], [issue('http_error', '/zzz')], ['/a']).regressed).toBe(false)
  })
  it('lỗi nhẹ mới ở trang vừa sửa không chặn', () => {
    expect(detectRegression([], [issue('img_alt', '/a'), issue('title_length', '/a')], ['/a']).regressed).toBe(false)
  })
})

describe('previewAutoFixes: xem trước không ghi gì', () => {
  it('đếm theo loại, bỏ trang đã có bản sửa, tính phần vượt giới hạn', () => {
    const issues = [...missing(28), issue('og_missing', '/s1'), issue('noindex', '/n1')]
    const p = previewAutoFixes(SITE, issues, [{ path: '/p1', field: 'canonical' }], '2026-12-28T06:00:00Z')
    expect(p).toMatchObject({ total: 28, thisRun: 25, remaining: 3, canonical: 27, share: 1 })
  })
})

// ---- Luồng một lượt, với phụ thuộc giả ----

interface Rig {
  deps: AutoDeps
  store: AutoStore
  state: { setting: AutoSetting; inserted: { id: string; path: string }[]; reverted: string[]; audits: string[]; pushes: string[][]; scans: number; saved: LastRun | null }
}
function rig(opts: {
  setting?: Partial<AutoSetting>; before: Issue[]; after?: Issue[]; installed?: boolean | null; history?: OverrideHistory[]
  rescan?: { error: string }; clock?: number[]
}): Rig {
  const state: Rig['state'] = {
    setting: { enabledAt: ENABLED, lastRun: null, ...opts.setting }, inserted: [], reverted: [], audits: [], pushes: [], scans: 0, saved: null,
  }
  let issueCalls = 0, tick = 0
  const clock = opts.clock ?? [0, 0, 0, 0, 0, 0, 0, 0]
  const deps: AutoDeps = {
    async scan() { state.scans++; return state.scans === 2 && opts.rescan ? opts.rescan : { pages: 20 } },
    async issues() { return issueCalls++ === 0 ? opts.before : (opts.after ?? opts.before) },
    async installed() { return opts.installed === undefined ? true : opts.installed },
    async push(_s, paths) { state.pushes.push(paths); return 0 },
    now: () => clock[Math.min(tick++, clock.length - 1)],
  }
  const store: AutoStore = {
    async getSetting() { return state.setting },
    async saveSetting(_s, s) { state.setting = s; state.saved = s.lastRun },
    async history() { return opts.history ?? [] },
    async insertFixes(_s, fixes) { state.inserted = fixes.map((f, i) => ({ id: `id${i}`, path: f.path })); return state.inserted },
    async revert(ids) { state.reverted = ids },
    async audit(action) { state.audits.push(action) },
  }
  return { deps, store, state }
}

describe('runAutoCycle', () => {
  it('Tự sửa tắt: chỉ quét, không ghi bản sửa nào', async () => {
    const r = rig({ setting: { enabledAt: null }, before: missing(3) })
    const out = await runAutoCycle(SITE, r.deps, r.store)
    expect(out).toEqual({ pages: 20, fixed: 0 })
    expect(r.state.inserted).toHaveLength(0)
    expect(r.state.scans).toBe(1)
  })

  it('web thật chưa cài gói thì không sửa, ghi lý do', async () => {
    const r = rig({ before: missing(3), installed: false })
    const out = await runAutoCycle(SITE, r.deps, r.store)
    expect(out).toMatchObject({ fixed: 0 })
    expect(r.state.inserted).toHaveLength(0)
    expect(r.state.saved?.skipped).toMatch(/chưa cài gói/)
    expect(r.state.setting.enabledAt).toBe(ENABLED)   // chưa cài gói không tự tắt, chỉ bỏ qua lượt này
  })

  it('không kết nối được tới web thì không sửa', async () => {
    const r = rig({ before: missing(3), installed: null })
    await runAutoCycle(SITE, r.deps, r.store)
    expect(r.state.inserted).toHaveLength(0)
    expect(r.state.saved?.skipped).toMatch(/Không kết nối/)
  })

  it('lần quét quá chậm thì không sửa trong lượt này', async () => {
    const r = rig({ before: missing(3), clock: [0, AUTO_TIME_LIMIT_MS + 1] })
    await runAutoCycle(SITE, r.deps, r.store)
    expect(r.state.inserted).toHaveLength(0)
    expect(r.state.saved?.skipped).toMatch(/quá nhiều thời gian/)
  })

  it('30 trang cần sửa: sửa 25, báo còn 5, báo web làm mới từng trang, quét lại', async () => {
    const r = rig({ before: missing(30), after: [] })
    const out = await runAutoCycle(SITE, r.deps, r.store)
    expect(out).toMatchObject({ fixed: 25 })
    expect(r.state.inserted).toHaveLength(25)
    expect(r.state.pushes).toHaveLength(1)
    expect(r.state.pushes[0]).toHaveLength(25)
    expect(r.state.scans).toBe(2)
    expect(r.state.saved).toMatchObject({ fixed: 25, remaining: 5 })
    expect(r.state.audits).toEqual(['seo.auto_batch'])
    expect(r.state.reverted).toHaveLength(0)
  })

  it('ý người thắng máy: trang đã hoàn tác sau khi bật thì không sửa lại', async () => {
    const r = rig({ before: missing(2), after: [], history: [{ path: '/p1', field: 'canonical', status: 'reverted', reverted_at: '2026-12-28T06:00:00Z' }] })
    await runAutoCycle(SITE, r.deps, r.store)
    expect(r.state.inserted.map(i => i.path)).toEqual(['/p2'])
  })

  it('chặn an toàn: sau khi sửa trang vừa sửa bị 404 thì hoàn tác cả đợt, tắt Tự sửa, báo làm mới lại', async () => {
    const r = rig({ before: missing(3), after: [issue('http_error', '/p2')] })
    const out = await runAutoCycle(SITE, r.deps, r.store)
    expect(out).toMatchObject({ fixed: 0, reverted: true })
    expect(r.state.reverted).toEqual(['id0', 'id1', 'id2'])
    expect(r.state.setting.enabledAt).toBeNull()
    expect(r.state.saved).toMatchObject({ reverted: true, paths: ['/p2'] })
    expect(r.state.pushes).toHaveLength(2)   // lần đầu sau khi sửa, lần hai sau khi hoàn tác
    expect(r.state.audits).toEqual(['seo.auto_batch', 'seo.auto_revert'])
    expect(r.state.scans).toBe(3)            // quét đầu, quét lại sau sửa, quét sau hoàn tác
  })

  it('chặn an toàn: quét lại sau khi sửa thất bại cũng hoàn tác và tắt', async () => {
    const r = rig({ before: missing(2), rescan: { error: 'Không truy cập được trang chủ' } })
    const out = await runAutoCycle(SITE, r.deps, r.store)
    expect(out).toMatchObject({ reverted: true })
    expect(r.state.reverted).toHaveLength(2)
    expect(r.state.setting.enabledAt).toBeNull()
  })

  it('lỗi cũ có sẵn từ trước ở trang vừa sửa không bị coi là do việc sửa gây ra', async () => {
    const before = [...missing(2), issue('http_error', '/p1')]
    const r = rig({ before, after: [issue('http_error', '/p1')] })
    const out = await runAutoCycle(SITE, r.deps, r.store)
    expect(out).toMatchObject({ fixed: expect.any(Number) })
    expect(r.state.reverted).toHaveLength(0)
  })

  const broken = () => rig({ before: missing(2), after: [issue('http_error', '/p1')] })
  const fail = async (): Promise<never> => { throw new Error('mất kết nối') }

  it('hoàn tác lỗi: vẫn tắt công tắc, vẫn ghi nhật ký, không báo đã hoàn tác', async () => {
    const r = broken()
    r.store.revert = fail
    const out = await runAutoCycle(SITE, r.deps, r.store)
    expect(out).toMatchObject({ unsafe: true, error: expect.stringContaining('CHƯA hoàn tác được 2 sửa đổi') })
    expect(out).not.toHaveProperty('reverted')
    expect(r.state.setting.enabledAt).toBeNull()
    expect(r.state.saved).toMatchObject({ reverted: false, fixed: 2 })
    expect(r.state.audits).toEqual(['seo.auto_batch', 'seo.auto_revert_failed'])
  })

  it('tắt công tắc lỗi: vẫn hoàn tác và ghi nhật ký, không báo đã tắt', async () => {
    const r = broken()
    r.store.saveSetting = fail
    const out = await runAutoCycle(SITE, r.deps, r.store)
    expect(out).toMatchObject({ unsafe: true, error: expect.stringContaining('CHƯA tắt được Tự sửa') })
    expect(out).not.toHaveProperty('reverted')
    expect(r.state.reverted).toHaveLength(2)
    expect(r.state.audits).toEqual(['seo.auto_batch', 'seo.auto_revert'])
  })

  it('cả hai lỗi: nói đủ hai việc chưa xong', async () => {
    const r = broken()
    r.store.revert = fail
    r.store.saveSetting = fail
    const out = await runAutoCycle(SITE, r.deps, r.store)
    expect((out as { error: string }).error).toMatch(/CHƯA hoàn tác.*CHƯA tắt/)
  })

  it('câu lỗi giữ đủ hai việc chưa xong trong 200 ký tự đầu dù lỗi database dài', async () => {
    const r = broken()
    const long = async (): Promise<never> => { throw new Error('x'.repeat(300)) }
    r.store.revert = long
    r.store.saveSetting = long
    const head = ((await runAutoCycle(SITE, r.deps, r.store)) as { error: string }).error.slice(0, 200)
    expect(head).toMatch(/CHƯA hoàn tác.*CHƯA tắt.*bấm Tắt/)
  })

  it('quét lại hoặc đọc lỗi bị ném sau khi đã sửa: vẫn hoàn tác và tắt', async () => {
    for (const step of ['scan', 'issues'] as const) {
      const r = rig({ before: missing(2), after: [] })
      const real = r.deps[step] as (s: string) => Promise<never>
      let calls = 0
      r.deps[step] = (async (s: string) => (++calls === 2 ? fail() : real(s))) as never
      expect(await runAutoCycle(SITE, r.deps, r.store), step).toMatchObject({ reverted: true })
      expect(r.state.reverted, step).toHaveLength(2)
      expect(r.state.setting.enabledAt, step).toBeNull()
    }
  })

  it('báo web làm mới hoặc ghi nhật ký bị ném: vẫn quét lại và kiểm an toàn', async () => {
    const r = rig({ before: missing(2), after: [] })
    r.deps.push = fail
    r.store.audit = fail
    expect(await runAutoCycle(SITE, r.deps, r.store)).toMatchObject({ fixed: 2, note: expect.stringContaining('2 trang web chưa làm mới') })
    expect(r.state.scans).toBe(2)
  })

  it('không đọc được cài đặt: trả lỗi, không sửa gì', async () => {
    const r = rig({ before: missing(2) })
    r.store.getSetting = fail
    expect(await runAutoCycle(SITE, r.deps, r.store)).toMatchObject({ error: expect.stringContaining('Không đọc được cài đặt') })
    expect(r.state.inserted).toHaveLength(0)
  })

  it('sửa được nhưng không ghi được kết quả lượt: vẫn trả số đã sửa, kèm ghi chú', async () => {
    const r = rig({ before: missing(2), after: [] })
    r.store.saveSetting = fail
    expect(await runAutoCycle(SITE, r.deps, r.store)).toMatchObject({ fixed: 2, note: expect.stringContaining('Chưa ghi được') })
  })

  it('site mẫu: không kiểm gói, không báo web làm mới', async () => {
    const issues = [{ ...issue('canonical_missing', '/demo-site/gioi-thieu'), url: 'http://localhost:3000/demo-site/gioi-thieu' }]
    const r = rig({ before: issues, after: [], installed: false })
    const out = await runAutoCycle('demo', r.deps, r.store)
    expect(out).toMatchObject({ fixed: 1 })
    expect(r.state.pushes).toHaveLength(0)
  })

  it('lần quét đầu thất bại thì trả lỗi và không đụng gì', async () => {
    const r = rig({ before: missing(2) })
    r.deps.scan = async () => ({ error: 'hỏng' })
    expect(await runAutoCycle(SITE, r.deps, r.store)).toEqual({ error: 'hỏng' })
    expect(r.state.inserted).toHaveLength(0)
  })
})
