// Settings theo bố cục demo gốc: một cột các khối. Khối chưa làm hiển thị ở trạng thái khóa kèm ghi chú,
// để không ai dán khóa bí mật vào ô không lưu đi đâu.
import Link from 'next/link'
import { emailConfigured, loadEmailSetting, type EmailSetting } from '@/lib/notify/email'
import { parsePeriod } from '@/lib/period'
import { getRepo } from '@/lib/repo'
import { createClient, supabaseConfigured } from '@/lib/supabase/server'
import { getSessionProfile } from '@/lib/users/session'
import { loadDomainRows } from '@/lib/views'
import { DomainManager, type DomainItem } from './domains/components'
import { AlertTypeToggles } from './AlertTypeToggles'
import { AlertEmailForm, ScanScheduleForm, ThresholdForm } from './forms'
import { Ga4Mapping } from './ga4/components'
import { GoogleConnect } from './google/components'
import { KwpConnect } from './kwp/components'
import { creditsToday, getDailyLimit, loadKwpKey } from '@/lib/kwp/store'
import { loadMode, loadServiceAccount } from '@/lib/google/store'
import { createAdminClient } from '@/lib/supabase/admin'
import { buildAlertConfig, type AlertRuleRow } from '@/lib/jobs/rules-config'
import { loadScanSchedule } from '@/lib/jobs/seo-scan'
import { loadSpeedRun, pageSpeedKey, SPEED_PROBLEM, type SpeedRun } from '@/lib/jobs/speed'
import { fmtDateTime } from '@/lib/format'
import { ALERT_TYPE_LIST } from '@/lib/settings/alert-types'

const input = 'w-full rounded-lg border border-line bg-bg px-3 py-2 text-xs text-muted'
const exportMain = 'rounded-md bg-[#6366f1] px-3.5 py-1.5 text-xs font-semibold text-white hover:opacity-90'
const exportPlain = 'rounded-md border border-line bg-bg2 px-3.5 py-1.5 text-xs font-semibold text-muted hover:border-accent hover:text-accent'

const Badge = ({ children }: { children: React.ReactNode }) => <span className="rounded-lg bg-bg px-2 py-0.5 text-[10px] text-faint">{children}</span>

function Card({ title, sub, badge, accent, children }: { title: string; sub?: string; badge?: React.ReactNode; accent?: string; children: React.ReactNode }) {
  return (
    <section className={`rounded-xl border bg-card p-[18px] ${accent ?? 'border-line'}`}>
      <div className="mb-3.5 flex items-center justify-between gap-3">
        <div>
          <h2 className="text-[13px] font-bold">{title}</h2>
          {sub && <p className="text-[11px] text-faint">{sub}</p>}
        </div>
        {badge}
      </div>
      {children}
    </section>
  )
}

export default async function SettingsPage() {
  const me = supabaseConfigured() ? await getSessionProfile() : null
  const isAdmin = me?.role === 'admin'

  let domains: DomainItem[] = []
  let groups: { id: string; name: string }[] = []
  let ruleRows: AlertRuleRow[] = []
  let email: EmailSetting = { enabled: false, recipients: [] }
  const mapping: Record<string, string[]> = {}
  let googleEmail: string | null = null
  let live = false
  let kwp = { connected: false, dailyLimit: 0, usedToday: 0 }
  const repo = await getRepo()

  // Khối cấu hình: chỉ Admin mới đọc (và mới tạo client quản trị để hỏi khóa).
  async function loadAdmin() {
    if (!isAdmin) return
    const sb = await createClient()
    const [g, d, r, rows, emailSetting, keyEmail, mode, links, kwpState] = await Promise.all([
      sb.from('domain_groups').select('id, name').order('sort_order'),
      sb.from('domains').select('id, hostname, display_name, group_id, gsc_site_url, deployed_override, status').order('hostname'),
      sb.from('alert_rules').select('type, params, enabled'),
      loadDomainRows(repo, parsePeriod({}, repo.dataEnd())),
      loadEmailSetting(sb),
      // Chỉ lấy email của service account để hiển thị; khóa không rời máy chủ. Chưa áp migration thì coi như chưa kết nối.
      loadServiceAccount(createAdminClient()).then(a => a?.client_email ?? null).catch(() => null),
      loadMode(sb),
      sb.from('ga4_property_domains').select('ga4_properties(property_id), domains(hostname)'),
      // Chỉ biết đã có key hay chưa; key không rời máy chủ. Chưa áp migration thì coi như chưa kết nối.
      Promise.all([loadKwpKey(createAdminClient()).then(k => k !== null).catch(() => false), getDailyLimit(createAdminClient()), creditsToday(createAdminClient()).catch(() => 0)]),
    ])
    if (g.error || d.error || links.error) throw new Error((g.error ?? d.error ?? links.error)!.message)
    groups = (g.data ?? []) as { id: string; name: string }[]
    ruleRows = (r.data ?? []) as AlertRuleRow[]
    email = emailSetting
    googleEmail = keyEmail
    live = mode === 'live'
    kwp = { connected: kwpState[0], dailyLimit: kwpState[1], usedToday: kwpState[2] }
    for (const l of links.data ?? []) {
      const pid = (l.ga4_properties as unknown as { property_id: string } | null)?.property_id
      const host = (l.domains as unknown as { hostname: string } | null)?.hostname
      if (pid && host) (mapping[pid] ??= []).push(host)
    }
    const groupName = new Map(groups.map(x => [x.id, x.name]))
    const status = new Map(rows.map(x => [x.domain.hostname, x]))
    domains = (d.data ?? []).map(x => {
      const s = status.get(x.hostname)
      return {
        id: x.id, hostname: x.hostname, displayName: x.display_name, groupId: x.group_id, groupName: groupName.get(x.group_id) ?? '–',
        gsc: x.gsc_site_url ?? '', override: x.deployed_override === null ? 'auto' : x.deployed_override ? 'yes' : 'no',
        archived: x.status === 'archived', deployed: s?.deployed ?? false, hasData: s?.hasData ?? false, unreachable: s?.unreachable ?? false,
      }
    })
  }

  // Viewer không đi qua loadAdmin nhưng vẫn xem được loại nào đang bật (RLS cho thành viên đọc alert_rules).
  async function loadViewerRules() {
    if (!me || isAdmin) return
    const { data } = await (await createClient()).from('alert_rules').select('type, params, enabled')
    ruleRows = (data ?? []) as AlertRuleRow[]
  }

  // Chỉ lấy việc có khóa hay không; khóa không rời máy chủ. undefined: đọc lỗi; null: chưa đo theo lịch lần nào.
  const hasSpeedKey = pageSpeedKey() !== undefined
  const loadSpeed = async (): Promise<SpeedRun | null | undefined> =>
    isAdmin ? createClient().then(loadSpeedRun).catch(() => undefined) : null

  // Mọi lượt đọc chạy cùng một đợt, không lượt nào đợi lượt khác.
  const [, , allDomains, openAlerts, scan, speedRun] = await Promise.all([
    loadAdmin(),
    loadViewerRules(),
    repo.listDomains(),
    me ? repo.alerts() : [],
    me ? createClient().then(loadScanSchedule) : null,
    loadSpeed(),
  ])

  const { params, disabled } = buildAlertConfig(ruleRows)
  const alertTypes = ALERT_TYPE_LIST.map(type => ({ type, enabled: !disabled.has(type), open: openAlerts.filter(a => a.type === type).length }))
  const thresholds = {
    clickHigh: params.click_drop.high_pct, clickCritical: params.click_drop.critical_pct, positionDiff: params.position_drop.min_diff,
    minClicks: params.click_drop.min_clicks, minImpressions: params.position_drop.min_impressions,
    slowMs: params.slow_response.threshold_ms, slowHighMs: params.slow_response.high_ms, minChecks: params.slow_response.min_checks,
    consecutive: params.site_down.consecutive,
  }

  return (
    <div className="grid max-w-[620px] gap-3.5">
      <h1 className="sr-only">Settings</h1>

      <Card title="🔑 API Keys - Kết nối dữ liệu thật" sub="GSC API + Google Analytics 4 · Khóa được lưu mã hóa trên máy chủ, không lưu ở trình duyệt" badge={<Badge>{live ? 'Số thật' : 'Số mô phỏng'}</Badge>} accent="border-accent/35">
        {isAdmin ? (
          <>
            <GoogleConnect email={googleEmail} live={live} />
            <Ga4Mapping mapping={mapping} domains={allDomains.map(d => d.hostname)} canDetect={!!googleEmail} />
          </>
        ) : <p className="text-xs text-muted">Chỉ quản trị viên được cấu hình kết nối.</p>}
      </Card>

      <Card title="Keyword Planner API" sub="Research từ khóa: volume, CPC, độ khó (keywordplanner.vn)" badge={<Badge>{kwp.connected ? 'Đã kết nối' : 'Chưa kết nối'}</Badge>}>
        {isAdmin
          ? <KwpConnect connected={kwp.connected} dailyLimit={kwp.dailyLimit} usedToday={kwp.usedToday} />
          : <p className="text-xs text-muted">Chỉ quản trị viên được cấu hình kết nối.</p>}
      </Card>

      {scan && (
        <div id="lich-quet" className="scroll-mt-16">
          <Card title="Lịch quét SEO" sub="Mỗi đêm 02:00 quét các web đã đến hạn, lần lượt từng web" badge={<Badge>{scan.schedule.paused ? 'Tạm dừng' : `${scan.schedule.everyDays} ngày một lần`}</Badge>}>
            {isAdmin ? <ScanScheduleForm schedule={scan.schedule} /> : <p className="text-xs text-muted">Chỉ quản trị viên được đổi lịch.</p>}
          </Card>
        </div>
      )}

      {isAdmin && (
        <Card title="Đo tốc độ (PageSpeed)" sub="Số đo thử trên di động. Lịch đo mỗi đêm 03:00, 03:15, 03:30" badge={<Badge>{hasSpeedKey ? 'Đã có khóa' : 'Chưa có khóa'}</Badge>}>
          <div className="space-y-1 text-xs">
            {!hasSpeedKey && <p className="text-bad">{SPEED_PROBLEM.no_key}.</p>}
            {speedRun === undefined ? <p className="text-bad">Không đọc được trạng thái đo. Tải lại trang để thử lại.</p>
              : speedRun === null ? <p className="text-muted">Lần đo theo lịch gần nhất: chưa có dữ liệu.</p>
              : (
                <>
                  <p>Lần đo theo lịch gần nhất: {fmtDateTime(speedRun.checkedAt)}</p>
                  <p className="tabular text-muted">
                    {speedRun.problem === 'no_table' || speedRun.problem === 'no_key'
                      ? 'Lần này không đo trang nào.'
                      : `Đo được ${speedRun.measured} trang · lỗi ${speedRun.failed} trang · còn ${speedRun.left} trang chưa đo`}
                  </p>
                  {speedRun.problem && <p className="text-bad">Vấn đề ở lần đó: {SPEED_PROBLEM[speedRun.problem]}.</p>}
                </>
              )}
            <p className="text-faint">Nút “Đo ngay” ở trang Audit của từng web không tính vào số này.</p>
          </div>
        </Card>
      )}

      {me && (
        <Card title="Loại cảnh báo" sub={isAdmin ? 'Áp dụng cho mọi web, có hiệu lực ngay khi đổi' : 'Chỉ quản trị viên được đổi'}>
          <AlertTypeToggles items={alertTypes} canEdit={isAdmin} />
        </Card>
      )}

      <Card title="Ngưỡng cảnh báo" sub={isAdmin ? 'Áp dụng từ lần Sync kế tiếp' : 'Chỉ quản trị viên được sửa'}>
        {isAdmin ? <ThresholdForm values={thresholds} canEdit /> : <p className="text-xs text-muted">Liên hệ quản trị viên để xem hoặc đổi ngưỡng.</p>}
      </Card>

      <Card title="Email nhận cảnh báo" badge={<Badge>{email.enabled && emailConfigured() ? 'Đang bật' : 'Đang tắt'}</Badge>}>
        {isAdmin
          ? <AlertEmailForm enabled={email.enabled} recipients={email.recipients} configured={emailConfigured()} />
          : <p className="text-xs text-muted">Chỉ quản trị viên được cấu hình email.</p>}
      </Card>

      {isAdmin
        ? <DomainManager domains={domains} groups={groups} />
        : <Card title="🌐 Quản lý Domain"><p className="text-xs text-muted">Chỉ quản trị viên mới quản lý được domain.</p></Card>}

      <Card title="📊 Xuất Report / Báo cáo" sub="Xuất dữ liệu tổng quan hoặc từng domain ra Excel / CSV / JSON · In PDF qua trình duyệt" accent="border-[#8b5cf6]/25">
        <div className="grid gap-2.5">
          <form action="/api/export" method="get" className="rounded-lg bg-bg p-3">
            <p className="mb-2 text-xs font-semibold">📁 Xuất Overview (tổng {allDomains.length} domains)</p>
            <div className="flex flex-wrap gap-2">
              <button name="format" value="xlsx" className={exportMain}>⬇ Excel tổng quan</button>
              <button name="format" value="csv" className={exportPlain}>⬇ CSV</button>
              <button name="format" value="json" className={exportPlain}>⬇ JSON raw</button>
              <a href="/?print=1" target="_blank" rel="noopener" className={exportPlain}>🖨 In / PDF</a>
            </div>
          </form>
          <form action="/api/export" method="get" className="rounded-lg bg-bg p-3">
            <p className="mb-2 text-xs font-semibold">🔍 Xuất theo từng Domain</p>
            <div className="mb-2 flex flex-wrap gap-2">
              <select name="host" required defaultValue="" aria-label="Domain" className={`${input} min-w-0 flex-1 basis-48`}>
                <option value="" disabled>-- Chọn domain --</option>
                {allDomains.map(d => <option key={d.hostname} value={d.hostname}>{d.displayName} ({d.hostname})</option>)}
              </select>
              <select name="range" aria-label="Khoảng thời gian" className={`${input} w-auto`}>
                <option value="28">28 ngày</option><option value="90">3 tháng</option><option value="180">6 tháng</option>
              </select>
            </div>
            <div className="flex flex-wrap gap-2">
              <button name="format" value="xlsx" className={`${exportMain} !bg-[#8b5cf6]`}>⬇ Excel domain này</button>
              <button name="format" value="csv" className={exportPlain}>⬇ CSV</button>
              <button name="format" value="json" className={exportPlain}>⬇ JSON</button>
            </div>
          </form>
        </div>
      </Card>

      <Card title="Người dùng" sub="Tạo tài khoản, cấp quyền, đặt lại mật khẩu">
        <p className="text-xs">
          {isAdmin
            ? <Link href="/settings/users" className="font-semibold text-accent hover:underline">Quản lý người dùng →</Link>
            : <span className="text-muted">Chỉ quản trị viên mới quản lý được người dùng.</span>}
        </p>
      </Card>
    </div>
  )
}
