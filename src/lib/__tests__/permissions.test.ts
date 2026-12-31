// Phân quyền ở lớp server action và route (spec 002). RLS và trigger đã kiểm trên DB thật, ở đây chỉ kiểm lớp server.
// Chỉ giả ranh giới (phiên, client Supabase, mạng); requireAdmin, getSessionProfile và admin-api chạy thật.
import { generateKeyPairSync } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

interface Op { method: string; args: unknown[] }
interface Query { client: 'user' | 'admin'; table: string; ops: Op[] }
type Reply = { data?: unknown; error?: { message: string; code?: string } | null }

const h = vi.hoisted(() => {
  const state = {
    user: null as { id: string; email: string } | null,
    profile: null as Record<string, unknown> | null,
    profileError: false,
    queries: [] as Query[],
    rpcs: [] as { client: string; name: string }[],
    reply: (() => ({})) as (q: Query) => Reply,
  }
  const isSessionRead = (q: Query) => q.client === 'user' && q.table === 'profiles'
    && q.ops.map(o => o.method).join() === 'select,eq,maybeSingle' && q.ops[0].args[0] === 'role, status, must_change_password'
  const answer = (q: Query): Reply => (isSessionRead(q)
    ? (state.profileError ? { data: null, error: { message: 'db lỗi' } } : { data: state.profile })
    : state.reply(q))
  const from = (client: 'user' | 'admin') => (table: string) => {
    const q: Query = { client, table, ops: [] }
    state.queries.push(q)
    const builder: unknown = new Proxy({}, {
      get(_t, prop: string) {
        if (prop === 'then') {
          return (ok: (v: unknown) => unknown, fail: (e: unknown) => unknown) =>
            Promise.resolve({ data: null, error: null, ...answer(q) }).then(ok, fail)
        }
        return (...args: unknown[]) => { q.ops.push({ method: prop, args }); return builder }
      },
    })
    return builder
  }
  const rpc = (client: string) => async (name: string) => { state.rpcs.push({ client, name }); return { data: null, error: null } }
  const auth = {
    getUser: vi.fn(async () => ({ data: { user: state.user }, error: null })),
    signInWithPassword: vi.fn(),
    updateUser: vi.fn(),
    signOut: vi.fn(),
  }
  const adminAuth = { createUser: vi.fn(), updateUserById: vi.fn() }
  const userClient = { from: from('user'), rpc: rpc('user'), auth }
  const adminClient = { from: from('admin'), rpc: rpc('admin'), auth: { admin: adminAuth } }
  return {
    state, isSessionRead, auth, adminAuth,
    createClient: vi.fn(async () => userClient),
    createAdminClient: vi.fn(() => adminClient),
    getRepo: vi.fn(),
    revalidatePath: vi.fn(),
  }
})

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: h.revalidatePath }))
vi.mock('next/headers', () => ({ cookies: async () => ({ getAll: () => [], set: () => undefined }), headers: async () => new Headers() }))
vi.mock('next/navigation', () => ({
  redirect: (to: string) => { throw new Error(`REDIRECT:${to}`) },
  notFound: () => { throw new Error('NOT_FOUND') },
  usePathname: () => '/', useRouter: () => ({}), useSearchParams: () => new URLSearchParams(),
}))
vi.mock('@/lib/supabase/server', () => ({ createClient: h.createClient, supabaseConfigured: () => true }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: h.createAdminClient }))
vi.mock('@/lib/repo', () => ({ getRepo: h.getRepo }))

import * as password from '../../app/(account)/account/password/actions'
import * as login from '../../app/(auth)/login/actions'
import * as alerts from '../../app/(dashboard)/alerts/actions'
import * as audit from '../../app/(dashboard)/audit/actions'
import * as uptime from '../../app/(dashboard)/keywords/actions'
import * as research from '../../app/(dashboard)/keywords/kwp-actions'
import * as settings from '../../app/(dashboard)/settings/actions'
import * as domains from '../../app/(dashboard)/settings/domains/actions'
import * as ga4 from '../../app/(dashboard)/settings/ga4/actions'
import * as google from '../../app/(dashboard)/settings/google/actions'
import * as kwp from '../../app/(dashboard)/settings/kwp/actions'
import * as users from '../../app/(dashboard)/settings/users/actions'
import * as sync from '../../app/(dashboard)/sync-action'
import * as tasks from '../../app/(dashboard)/tasks/actions'
import DashboardLayout from '../../app/(dashboard)/layout'
import AccountLayout from '../../app/(account)/layout'
import { GET as exportGet } from '../../app/api/export/route'
import { createMemoryRepo } from '../repo/memory'

const ADMIN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const OTHER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const NOT_SIGNED_IN = 'Chưa đăng nhập hoặc tài khoản đã bị vô hiệu hóa'
const NOT_ADMIN = 'Không có quyền thực hiện thao tác này'

type Persona = 'anon' | 'viewer' | 'disabledAdmin' | 'noProfile' | 'profileError' | 'admin'
function as(p: Persona, over: { mustChange?: boolean } = {}) {
  const s = h.state
  s.user = p === 'anon' ? null : { id: ADMIN, email: 'boss@example.com' }
  s.profileError = p === 'profileError'
  s.profile = p === 'anon' || p === 'noProfile' ? null : {
    role: p === 'viewer' ? 'viewer' : 'admin',
    status: p === 'disabledAdmin' ? 'disabled' : 'active',
    must_change_password: over.mustChange ?? false,
  }
}

/** Mọi thứ đã chạm ngoài việc đọc phiên của chính người gọi. */
const touched = (fetchCalls: number) => [
  ...h.state.queries.filter(q => !h.isSessionRead(q)).map(q => `${q.client}.from(${q.table})`),
  ...h.state.rpcs.map(r => `${r.client}.rpc(${r.name})`),
  ...(h.createAdminClient.mock.calls.length ? ['createAdminClient'] : []),
  ...(h.adminAuth.createUser.mock.calls.length ? ['createUser'] : []),
  ...(h.adminAuth.updateUserById.mock.calls.length ? ['updateUserById'] : []),
  ...(h.auth.signInWithPassword.mock.calls.length ? ['signInWithPassword'] : []),
  ...(h.auth.updateUser.mock.calls.length ? ['updateUser'] : []),
  ...(fetchCalls ? ['fetch'] : []),
]

const form = (o: Record<string, string>) => {
  const fd = new FormData()
  for (const [k, v] of Object.entries(o)) fd.set(k, v)
  return fd
}

let fetchSpy: ReturnType<typeof vi.fn>
beforeEach(() => {
  vi.clearAllMocks()
  h.state.queries = []
  h.state.rpcs = []
  h.state.reply = () => ({})
  h.auth.signInWithPassword.mockResolvedValue({ data: { user: null }, error: null })
  h.auth.updateUser.mockResolvedValue({ error: null })
  h.auth.signOut.mockResolvedValue({ error: null })
  h.adminAuth.createUser.mockImplementation(async () => ({ data: { user: { id: OTHER } }, error: null }))
  h.adminAuth.updateUserById.mockResolvedValue({ error: null })
  h.getRepo.mockImplementation(async () => createMemoryRepo(new Date('2026-12-30T17:30:00Z')))
  fetchSpy = vi.fn(async () => { throw new Error('test không được gọi mạng') })
  vi.stubGlobal('fetch', fetchSpy)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

/* ───────── Danh sách action ───────── */

const serviceAccount = JSON.stringify({
  type: 'service_account',
  client_email: 'bot@test-project.iam.gserviceaccount.com',
  private_key: generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } }).privateKey,
})
const thresholds = { clickHigh: '20', clickCritical: '40', minClicks: '10', positionDiff: '3', minImpressions: '100', slowMs: '2000', slowHighMs: '5000', minChecks: '3', consecutive: '2' }

type Call = () => Promise<unknown>
/** Chỉ Admin. Tham số đều hợp lệ, để lời từ chối chắc chắn là do quyền (đối chứng bằng test Admin ở dưới). */
const ADMIN_ONLY: Record<string, Record<string, Call>> = {
  '(dashboard)/alerts/actions.ts': {
    ackAlert: () => alerts.ackAlert(OTHER),
    resolveAlert: () => alerts.resolveAlert(OTHER),
  },
  '(dashboard)/audit/actions.ts': {
    scanSite: () => audit.scanSite(null, form({ site: 'suaembe.com' })),
    measureSpeed: () => audit.measureSpeed(null, form({ site: 'suaembe.com' })),
    applyOverride: () => audit.applyOverride(null, form({ site: 'suaembe.com', path: '/a', field: 'title', value: 'Tiêu đề mới' })),
    applyFix: () => audit.applyFix(null, form({ site: 'suaembe.com', path: '/a', code: 'noindex' })),
    setAutoFix: () => audit.setAutoFix(null, form({ site: 'suaembe.com', on: '1' })),
    revertOverride: () => audit.revertOverride(null, form({ id: OTHER })),
    checkInstall: () => audit.checkInstall(null, form({ site: 'suaembe.com' })),
    refreshApplied: () => audit.refreshApplied(null, form({ site: 'suaembe.com' })),
    applyFixBatch: () => audit.applyFixBatch(null, form({ site: 'suaembe.com', code: 'noindex' })),
    revertBatch: () => audit.revertBatch(null, form({ batch: OTHER })),
  },
  '(dashboard)/keywords/actions.ts': { checkUptimeNow: () => uptime.checkUptimeNow() },
  '(dashboard)/keywords/kwp-actions.ts': { runKeywordResearch: () => research.runKeywordResearch({ kind: 'ideas', text: 'seo', limit: 50 }) },
  '(dashboard)/settings/actions.ts': {
    saveThresholds: () => settings.saveThresholds(null, form(thresholds)),
    setAlertEnabled: () => settings.setAlertEnabled('site_down', false),
    saveScanSchedule: () => settings.saveScanSchedule(null, form({ cycle: '7', autoFix: 'on' })),
    saveAlertEmail: () => settings.saveAlertEmail(null, form({ recipients: 'a@example.com', enabled: 'on' })),
    sendTestEmail: () => settings.sendTestEmail(),
  },
  '(dashboard)/settings/domains/actions.ts': {
    addDomain: () => domains.addDomain(null, form({ hostname: 'example.com', displayName: 'Ví dụ', groupId: OTHER, gsc: '' })),
    updateDomain: () => domains.updateDomain(null, form({ id: OTHER, displayName: 'Ví dụ', groupId: OTHER, gsc: '', deployed: 'auto' })),
    setDomainStatus: () => domains.setDomainStatus(OTHER, 'archived'),
    setDeployed: () => domains.setDeployed(OTHER, 'yes'),
  },
  '(dashboard)/settings/ga4/actions.ts': {
    addGa4Mapping: () => ga4.addGa4Mapping('123456789', ['example.com']),
    importGa4Mapping: () => ga4.importGa4Mapping(JSON.stringify({ '123456789': ['example.com'] })),
    removeGa4Domain: () => ga4.removeGa4Domain('example.com'),
  },
  '(dashboard)/settings/google/actions.ts': {
    saveGoogleKey: () => google.saveGoogleKey(serviceAccount),
    deleteGoogleKey: () => google.deleteGoogleKey(),
    checkGoogle: () => google.checkGoogle(),
    autoDetectGa4: () => google.autoDetectGa4(),
    switchToLive: () => google.switchToLive(),
  },
  '(dashboard)/settings/kwp/actions.ts': {
    testKwpKey: () => kwp.testKwpKey('kwp_live_abcdefgh'),
    saveKwpApiKey: () => kwp.saveKwpApiKey('kwp_live_abcdefgh'),
    deleteKwpApiKey: () => kwp.deleteKwpApiKey(),
    saveKwpDailyLimit: () => kwp.saveKwpDailyLimit(100),
  },
  '(dashboard)/settings/users/actions.ts': {
    createUsers: () => users.createUsers(null, form({ role: 'admin', text: 'new@example.com, Zx9!kQ2#mLp7' })),
    resetPassword: () => users.resetPassword(null, form({ userId: OTHER, password: 'Zx9!kQ2#mLp7' })),
    setRole: () => users.setRole(OTHER, 'admin'),
    setStatus: () => users.setStatus(OTHER, 'disabled'),
  },
  '(dashboard)/sync-action.ts': { syncNow: () => sync.syncNow() },
  '(dashboard)/tasks/actions.ts': {
    // Ô để trống vẫn được form thật gửi lên dưới dạng chuỗi rỗng.
    createTask: () => tasks.createTask(null, form({ hostname: 'example.com', title: 'Việc thử', source: 'manual', assigneeId: '', dueDate: '', alertId: '', actionKey: '' })),
    updateTask: () => tasks.updateTask(null, form({ taskId: OTHER, status: 'done', assigneeId: '', dueDate: '', doneOn: '', resultNote: '' })),
  },
}

/** Action không đòi quyền Admin, có lý do; mỗi cái được thử riêng ở dưới. */
const NOT_ADMIN_ONLY: Record<string, string[]> = {
  '(account)/account/password/actions.ts': ['changePassword'],   // Viewer đổi mật khẩu của chính mình
  '(auth)/login/actions.ts': ['signIn'],                          // công khai: người chưa đăng nhập mới cần đăng nhập
  '(dashboard)/keywords/kwp-actions.ts': ['openKwpRun'],          // Viewer chỉ đọc kết quả đã lưu
}

const MODULES: Record<string, object> = {
  '(account)/account/password/actions.ts': password,
  '(auth)/login/actions.ts': login,
  '(dashboard)/alerts/actions.ts': alerts,
  '(dashboard)/audit/actions.ts': audit,
  '(dashboard)/keywords/actions.ts': uptime,
  '(dashboard)/keywords/kwp-actions.ts': research,
  '(dashboard)/settings/actions.ts': settings,
  '(dashboard)/settings/domains/actions.ts': domains,
  '(dashboard)/settings/ga4/actions.ts': ga4,
  '(dashboard)/settings/google/actions.ts': google,
  '(dashboard)/settings/kwp/actions.ts': kwp,
  '(dashboard)/settings/users/actions.ts': users,
  '(dashboard)/sync-action.ts': sync,
  '(dashboard)/tasks/actions.ts': tasks,
}

const SRC = path.resolve(__dirname, '../..')
const sources = (readdirSync(SRC, { recursive: true }) as string[])
  .map(f => f.replace(/\\/g, '/'))
  .filter(f => /\.tsx?$/.test(f) && !f.includes('__tests__'))

describe('danh sách server action và route khớp với mã nguồn', () => {
  it("mọi file có 'use server' (kể cả khai trong thân hàm) đều nằm trong test này", () => {
    const found = sources.filter(f => /^\s*['"]use server['"]/m.test(readFileSync(path.join(SRC, f), 'utf8')))
    expect(found.sort()).toEqual(Object.keys(MODULES).map(f => `app/${f}`).sort())
  })

  it.each(Object.keys(MODULES))('%s: mọi hàm xuất ra đều đã được phân loại', file => {
    const exported = Object.entries(MODULES[file]).filter(([, v]) => typeof v === 'function').map(([k]) => k)
    const listed = [...Object.keys(ADMIN_ONLY[file] ?? {}), ...(NOT_ADMIN_ONLY[file] ?? [])]
    expect(exported.sort()).toEqual(listed.sort())
  })

  it('route mới ngoài cron và public phải được thêm test quyền', () => {
    const api = sources.filter(f => /^app\/api\/.*route\.tsx?$/.test(f) && !/^app\/api\/(cron|public)\//.test(f))
    expect(api).toEqual(['app/api/export/route.ts'])
  })
})

/* ───────── Từ chối ───────── */

const cases = Object.entries(ADMIN_ONLY).flatMap(([file, fns]) => Object.entries(fns).map(([name, call]) => ({ file, name, call })))

describe.each([
  ['chưa đăng nhập', 'anon', NOT_SIGNED_IN],
  ['Viewer', 'viewer', NOT_ADMIN],
  ['Admin đã bị vô hiệu hóa', 'disabledAdmin', NOT_SIGNED_IN],
  ['có phiên nhưng không có hồ sơ', 'noProfile', NOT_SIGNED_IN],
  ['đọc hồ sơ bị lỗi', 'profileError', NOT_SIGNED_IN],
] as const)('%s bị từ chối', (_label, persona, message) => {
  it.each(cases)('$name ($file)', async ({ call }) => {
    as(persona)
    expect(await call()).toMatchObject({ error: message })
    expect(touched(fetchSpy.mock.calls.length)).toEqual([])
    expect(h.revalidatePath).not.toHaveBeenCalled()
  })
})

describe('đối chứng: cùng tham số đó, Admin đi qua được lớp quyền', () => {
  it.each(cases)('$name ($file)', async ({ call }) => {
    as('admin')
    // Dữ liệu giả rỗng nên action có thể báo lỗi hoặc ném ra; chỉ cần nó đã làm tới bước chạm DB hay mạng.
    const out = await call().catch(e => ({ error: String(e) })) as { error?: string } | null
    expect([NOT_SIGNED_IN, NOT_ADMIN]).not.toContain(out?.error)
    expect(touched(fetchSpy.mock.calls.length)).not.toEqual([])
  })
})

/* ───────── Action không chỉ dành cho Admin ───────── */

describe('openKwpRun (chỉ đọc)', () => {
  it.each(['anon', 'disabledAdmin', 'noProfile', 'profileError'] as const)('%s bị từ chối', async p => {
    as(p)
    expect(await research.openKwpRun(OTHER)).toEqual({ error: NOT_SIGNED_IN })
    expect(touched(fetchSpy.mock.calls.length)).toEqual([])
  })

  it('Viewer đọc bằng phiên của mình, không ghi, không dùng service role', async () => {
    as('viewer')
    await research.openKwpRun(OTHER)
    const reads = h.state.queries.filter(q => !h.isSessionRead(q))
    expect(reads.length).toBeGreaterThan(0)
    expect(reads.flatMap(q => q.ops.map(o => o.method)).filter(m => ['insert', 'update', 'upsert', 'delete'].includes(m))).toEqual([])
    expect(h.createAdminClient).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})

const writes = () => h.state.queries.flatMap(q => q.ops
  .filter(o => ['insert', 'update', 'upsert', 'delete'].includes(o.method))
  .map(o => ({ client: q.client, table: q.table, method: o.method, value: o.args[0], filters: q.ops.filter(f => f.method === 'eq').map(f => f.args) })))
const audits = () => writes().filter(w => w.table === 'audit_log').map(w => w.value as { action: string; actor_id: string; entity_id: string; diff: unknown })

describe('changePassword', () => {
  const current = 'Cu-mat-khau-1!'
  const next = 'Moi-mat-khau-9#'
  const fd = (over: Record<string, string> = {}) => form({ current, next, confirm: next, ...over })

  it.each(['anon', 'disabledAdmin', 'noProfile', 'profileError'] as const)('%s bị từ chối', async p => {
    as(p)
    expect(await password.changePassword(null, fd())).toEqual({ error: 'Phiên đăng nhập không hợp lệ' })
    expect(touched(fetchSpy.mock.calls.length)).toEqual([])
  })

  it('Viewer đổi được, chỉ tài khoản của mình dù form gửi kèm userId người khác; audit không có mật khẩu', async () => {
    as('viewer', { mustChange: true })
    await expect(password.changePassword(null, fd({ userId: OTHER }))).rejects.toThrow('REDIRECT:/')
    expect(h.auth.signInWithPassword).toHaveBeenCalledWith({ email: 'boss@example.com', password: current })
    expect(h.auth.updateUser).toHaveBeenCalledWith({ password: next })
    expect(h.adminAuth.updateUserById).not.toHaveBeenCalled()
    const profile = writes().filter(w => w.table === 'profiles')
    expect(profile).toEqual([expect.objectContaining({ value: { must_change_password: false }, filters: [['id', ADMIN]] })])
    expect(audits()).toHaveLength(1)
    const log = JSON.stringify(audits())
    expect(log).not.toContain(current)
    expect(log).not.toContain(next)
  })

  it('sai mật khẩu hiện tại: không đổi, không gỡ cờ buộc đổi, không ghi audit', async () => {
    as('viewer', { mustChange: true })
    h.auth.signInWithPassword.mockResolvedValue({ data: { user: null }, error: { message: 'Invalid login' } })
    expect(await password.changePassword(null, fd())).toEqual({ error: 'Mật khẩu hiện tại không đúng' })
    expect(h.auth.updateUser).not.toHaveBeenCalled()
    expect(h.createAdminClient).not.toHaveBeenCalled()
  })

  it('Auth từ chối đổi: cờ buộc đổi giữ nguyên', async () => {
    as('viewer', { mustChange: true })
    h.auth.updateUser.mockResolvedValue({ error: { message: 'weak password' } })
    expect(await password.changePassword(null, fd())).toEqual({ error: 'weak password' })
    expect(h.createAdminClient).not.toHaveBeenCalled()
  })

  it.each([
    ['ngắn', 'Ab1!xyz'],
    ['phổ biến', 'veagroup123'],
    ['chứa email', 'boss-Secret-99'],
  ])('mật khẩu mới %s bị từ chối trước khi gọi Auth', async (_n, weak) => {
    as('viewer')
    expect(await password.changePassword(null, fd({ next: weak, confirm: weak }))).toHaveProperty('error')
    expect(h.auth.signInWithPassword).not.toHaveBeenCalled()
    expect(h.auth.updateUser).not.toHaveBeenCalled()
  })
})

describe('signIn (công khai)', () => {
  const fd = () => form({ email: 'Boss@Example.com', password: 'bat-ky' })

  it('tài khoản bị vô hiệu hóa: đăng xuất ngay, báo rõ, không ghi lần đăng nhập', async () => {
    h.auth.signInWithPassword.mockResolvedValue({ data: { user: { id: ADMIN } }, error: null })
    h.state.reply = () => ({ data: { status: 'disabled' } })
    expect((await login.signIn(null, fd()))?.error).toContain('vô hiệu hóa')
    expect(h.auth.signOut).toHaveBeenCalledOnce()
    expect(h.createAdminClient).not.toHaveBeenCalled()
  })

  it('không có hồ sơ: không cho vào', async () => {
    h.auth.signInWithPassword.mockResolvedValue({ data: { user: { id: ADMIN } }, error: null })
    expect(await login.signIn(null, fd())).toHaveProperty('error')
    expect(h.auth.signOut).toHaveBeenCalledOnce()
  })

  it('sai thông tin: thông báo chung, không dùng service role', async () => {
    h.auth.signInWithPassword.mockResolvedValue({ data: { user: null }, error: { message: 'x', status: 400 } })
    expect(await login.signIn(null, fd())).toEqual({ error: 'Email hoặc mật khẩu không đúng' })
    expect(h.createAdminClient).not.toHaveBeenCalled()
    expect(h.auth.signInWithPassword).toHaveBeenCalledWith({ email: 'boss@example.com', password: 'bat-ky' })
  })
})

/* ───────── Quản lý người dùng ───────── */

describe('settings/users', () => {
  const strong = 'Zx9!kQ2#mLp7'
  beforeEach(() => as('admin'))
  const withTarget = (email = 'target@example.com') => {
    h.state.reply = q => (q.client === 'user' && q.table === 'profiles' ? { data: { email, id: OTHER } } : {})
  }
  const reset = (userId: string, pw = strong) => users.resetPassword(null, form({ userId, password: pw }))

  it('Admin không tự đặt lại mật khẩu của mình qua đây', async () => {
    withTarget('boss@example.com')
    expect(await reset(ADMIN)).toHaveProperty('error')
    expect(h.adminAuth.updateUserById).not.toHaveBeenCalled()
  })

  it('không lách được bằng cách viết hoa mã tài khoản của chính mình (Postgres và Auth coi UUID không phân biệt hoa thường)', async () => {
    withTarget('boss@example.com')
    expect(await reset(ADMIN.toUpperCase())).toHaveProperty('error')
    expect(h.adminAuth.updateUserById).not.toHaveBeenCalled()
  })

  it.each([
    ['rỗng', ''],
    ['9 ký tự', 'Ab1!xyz9Q'],
    ['phổ biến', '1234567890'],
    ['lặp một ký tự', 'aaaaaaaaaaaa'],
    ['chứa email', 'target-Secret-1'],
    ['dài hơn 72', 'Ab1!'.repeat(19)],
  ])('đặt lại với mật khẩu %s bị từ chối, không chạm Auth, không ghi audit', async (_n, weak) => {
    withTarget()
    expect(await reset(OTHER, weak)).toHaveProperty('error')
    expect(h.createAdminClient).not.toHaveBeenCalled()
  })

  it('đặt lại cho tài khoản không tồn tại: không chạm Auth', async () => {
    expect(await reset(OTHER)).toEqual({ error: 'Không tìm thấy tài khoản' })
    expect(h.createAdminClient).not.toHaveBeenCalled()
  })

  it('đặt lại thành công: buộc đổi, một dòng audit không có mật khẩu', async () => {
    withTarget()
    expect(await reset(OTHER)).toEqual({ ok: true })
    expect(h.adminAuth.updateUserById).toHaveBeenCalledWith(OTHER, { password: strong })
    expect(writes().filter(w => w.table === 'profiles')).toEqual([expect.objectContaining({ value: { must_change_password: true }, filters: [['id', OTHER]] })])
    expect(audits()).toEqual([expect.objectContaining({ actor_id: ADMIN, action: 'user.reset_password', entity_id: OTHER })])
    expect(JSON.stringify(audits())).not.toContain(strong)
  })

  it('Auth từ chối đặt lại: báo lỗi, không ghi audit', async () => {
    withTarget()
    h.adminAuth.updateUserById.mockResolvedValue({ error: { message: 'auth lỗi' } })
    expect(await reset(OTHER)).toEqual({ error: 'auth lỗi' })
    expect(audits()).toEqual([])
  })

  it('tạo nhiều dòng: dòng đúng được tạo, dòng sai được báo; mật khẩu không nằm trong kết quả hay audit', async () => {
    const out = await users.createUsers(null, form({ role: 'viewer', text: `good@example.com, ${strong}\nsai-email, ${strong}\nweak@example.com, 123456` }))
    expect(out?.results?.filter(r => r.ok).map(r => r.email)).toEqual(['good@example.com'])
    expect(out?.results?.filter(r => !r.ok)).toHaveLength(2)
    expect(h.adminAuth.createUser).toHaveBeenCalledOnce()
    expect(audits()).toEqual([expect.objectContaining({ actor_id: ADMIN, action: 'user.create', diff: { email: 'good@example.com', role: 'viewer' } })])
    expect(JSON.stringify([audits(), out])).not.toContain(strong)
  })

  it('mật khẩu chung yếu: không tạo tài khoản nào', async () => {
    const out = await users.createUsers(null, form({ role: 'viewer', text: 'a@example.com\nb@example.com', sharedPassword: 'password123' }))
    expect(out?.results?.every(r => !r.ok)).toBe(true)
    expect(h.createAdminClient).not.toHaveBeenCalled()
  })

  it('email đã tồn tại (chạy lần hai): báo rõ, không ghi audit, xóa dòng chờ', async () => {
    h.adminAuth.createUser.mockResolvedValue({ data: { user: null }, error: { message: 'User already registered' } })
    const out = await users.createUsers(null, form({ role: 'admin', text: `Dup@Example.com, ${strong}` }))
    expect(out?.results).toEqual([{ email: 'dup@example.com', ok: false, error: 'Email đã tồn tại' }])
    expect(audits()).toEqual([])
    expect(writes().filter(w => w.table === 'pending_users').map(w => w.method)).toEqual(['upsert', 'delete'])
  })

  it('vai trò lạ bị từ chối ở cả tạo và đổi vai trò', async () => {
    expect(await users.createUsers(null, form({ role: 'owner', text: `a@example.com, ${strong}` }))).toHaveProperty('error')
    expect(await users.setRole(OTHER, 'owner')).toHaveProperty('error')
    expect(await users.setStatus(OTHER, 'deleted')).toHaveProperty('error')
    expect(touched(fetchSpy.mock.calls.length)).toEqual([])
  })

  it.each([
    ['Admin cuối', () => users.setStatus(OTHER, 'disabled')],
    ['tự khóa', () => users.setStatus(ADMIN, 'disabled')],
    ['hạ quyền Admin cuối', () => users.setRole(ADMIN, 'viewer')],
  ])('database trả lỗi (%s): trả đúng lỗi, không ban ở Auth', async (label, call) => {
    h.state.reply = () => ({ error: { message: label } })
    expect(await call()).toEqual({ error: label })
    expect(h.adminAuth.updateUserById).not.toHaveBeenCalled()
    expect(h.createAdminClient).not.toHaveBeenCalled()
  })

  it('RLS không cho sửa dòng nào: báo lỗi, không ban', async () => {
    h.state.reply = () => ({ data: [] })
    expect(await users.setStatus(OTHER, 'disabled')).toHaveProperty('error')
    expect(h.createAdminClient).not.toHaveBeenCalled()
  })

  it.each([['disabled', '876000h'], ['active', 'none']])('đổi trạng thái %s thì đặt ban_duration = %s', async (status, ban) => {
    h.state.reply = () => ({ data: [{ id: OTHER }] })
    expect(await users.setStatus(OTHER, status)).toEqual({ ok: true })
    expect(h.adminAuth.updateUserById).toHaveBeenCalledWith(OTHER, { ban_duration: ban })
  })

  it('chặn ở Auth thất bại thì phải báo, không nói là xong', async () => {
    h.state.reply = () => ({ data: [{ id: OTHER }] })
    h.adminAuth.updateUserById.mockResolvedValue({ error: { message: 'auth lỗi' } })
    const out = await users.setStatus(OTHER, 'disabled')
    expect(out?.ok).toBeUndefined()
    expect(out?.error).toContain('auth lỗi')
  })
})

/* ───────── api/export ───────── */

describe('api/export', () => {
  const get = (query: string) => exportGet(new Request(`http://localhost/api/export${query}`))
  const queries = ['', '?format=json', '?format=xlsx', '?host=suaembe.com', '?type=audit', '?type=audit&format=csv']

  it.each(['anon', 'disabledAdmin', 'noProfile', 'profileError'] as const)('%s: 401, không đọc dữ liệu', async p => {
    as(p)
    for (const q of queries) {
      const res = await get(q)
      expect(res.status, q).toBe(401)
      expect(await res.text(), q).toBe('Unauthorized')
    }
    expect(h.getRepo).not.toHaveBeenCalled()
    expect(touched(fetchSpy.mock.calls.length)).toEqual([])
  })

  it('Viewer xuất được dữ liệu (chỉ đọc)', async () => {
    as('viewer')
    const res = await get('?format=csv')
    expect(res.status).toBe(200)
    expect(await res.text()).toContain('Website')
    expect(writes()).toEqual([])
    expect(h.createAdminClient).not.toHaveBeenCalled()
  })
})

/* ───────── Chuyển hướng của layout ───────── */

describe.each([
  ['dashboard', DashboardLayout as (p: { children: null }) => Promise<unknown>],
  ['account', AccountLayout as (p: { children: null }) => Promise<unknown>],
])('layout %s', (name, layout) => {
  const open = () => layout({ children: null })

  it('chưa đăng nhập → /login', async () => {
    as('anon')
    await expect(open()).rejects.toThrow(/^REDIRECT:\/login$/)
  })

  it('bị vô hiệu hóa (kể cả đang bị buộc đổi mật khẩu) → đăng xuất', async () => {
    as('disabledAdmin', { mustChange: true })
    await expect(open()).rejects.toThrow('REDIRECT:/auth/signout?reason=disabled')
  })

  it('bị buộc đổi mật khẩu', async () => {
    as('viewer', { mustChange: true })
    // Trang tài khoản chính là nơi đổi nên không được chuyển hướng tiếp (tránh vòng lặp).
    if (name === 'dashboard') await expect(open()).rejects.toThrow(/^REDIRECT:\/account\/password$/)
    else await expect(open()).resolves.toBeTruthy()
  })
})
