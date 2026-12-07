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
import { AlertEmailForm, ThresholdForm } from './forms'
import { Ga4Mapping } from './ga4/components'
import { buildAlertConfig, type AlertRuleRow } from '@/lib/jobs/rules-config'

const input = 'w-full rounded-lg border border-line bg-bg px-3 py-2 text-xs text-muted'
const fieldLabel = 'mb-1 block text-[11px] font-bold uppercase tracking-wide text-muted'
const exportMain = 'rounded-md bg-[#6366f1] px-3.5 py-1.5 text-xs font-semibold text-white hover:opacity-90'
const exportPlain = 'rounded-md border border-line bg-bg2 px-3.5 py-1.5 text-xs font-semibold text-muted hover:border-accent hover:text-accent'
const off = 'cursor-not-allowed rounded-md border border-line bg-bg px-4 py-[7px] text-xs font-semibold text-faint'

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

function Source({ mark, color, name, field, note, actions }: { mark: string; color: string; name: string; field: string; note: string; actions: string[] }) {
  return (
    <div>
      <div className="mb-2.5 flex items-center gap-2">
        <span className="grid h-[22px] w-[22px] place-items-center rounded text-[10px] font-bold text-white" style={{ background: color }}>{mark}</span>
        <span className="text-xs font-bold">{name}</span>
        <Badge>Chưa kết nối</Badge>
      </div>
      <label className={fieldLabel}>{field}</label>
      <textarea disabled rows={3} className={`${input} cursor-not-allowed font-mono`} placeholder='{"type":"service_account","project_id":"...","private_key":"...","client_email":"...@....iam.gserviceaccount.com"}' />
      <p className="mb-2.5 mt-1.5 text-[11px] text-faint">⚠ {note}</p>
      <div className="flex flex-wrap gap-2">{actions.map(a => <button key={a} type="button" disabled className={off}>{a}</button>)}</div>
    </div>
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
  const allDomains = await (await getRepo()).listDomains()
  if (isAdmin) {
    const sb = await createClient()
    const repo = await getRepo()
    const [g, d, r, rows] = await Promise.all([
      sb.from('domain_groups').select('id, name').order('sort_order'),
      sb.from('domains').select('id, hostname, display_name, group_id, gsc_site_url, deployed_override, status').order('hostname'),
      sb.from('alert_rules').select('type, params, enabled'),
      loadDomainRows(repo, parsePeriod({}, repo.dataEnd())),
    ])
    if (g.error || d.error) throw new Error((g.error ?? d.error)!.message)
    groups = (g.data ?? []) as { id: string; name: string }[]
    ruleRows = (r.data ?? []) as AlertRuleRow[]
    email = await loadEmailSetting(sb)
    const links = await sb.from('ga4_property_domains').select('ga4_properties(property_id), domains(hostname)')
    if (links.error) throw new Error(links.error.message)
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

  const { params } = buildAlertConfig(ruleRows)
  const thresholds = {
    clickHigh: params.click_drop.high_pct, clickCritical: params.click_drop.critical_pct, positionDiff: params.position_drop.min_diff,
    slowMs: params.slow_response.threshold_ms, slowHighMs: params.slow_response.high_ms, minChecks: params.slow_response.min_checks,
    consecutive: params.site_down.consecutive,
  }

  return (
    <div className="grid max-w-[620px] gap-3.5">
      <h1 className="sr-only">Settings</h1>

      <Card title="🔑 API Keys - Kết nối dữ liệu thật" sub="GSC API + Google Analytics 4 · Khóa sẽ được lưu mã hóa trên máy chủ, không lưu ở trình duyệt" badge={<Badge>Chưa kết nối</Badge>} accent="border-accent/35">
        <p className="mb-3.5 rounded-lg border border-warn/30 bg-warn/10 px-3 py-2 text-[11px] text-warn">
          Phần kết nối đang được làm: các ô khóa API đang tắt, bạn chưa cần dán khóa vào đâu. Gán property GA4 cho domain bên dưới dùng được.
        </p>
        <Source mark="G" color="#4285f4" name="Google Search Console API" field="Service Account JSON (dán toàn bộ nội dung file .json)"
          note='Sau khi tạo Service Account, thêm email của nó vào GSC property với quyền "Restricted" hoặc "Full".' actions={['Kết nối GSC →', 'Test query', 'Xóa key']} />
        <div className="mt-[18px] border-t border-line pt-[18px]">
          <Source mark="G4" color="#e37400" name="Google Analytics 4" field="Service Account JSON Key (dùng chung cho tất cả properties)"
            note="Thêm email Service Account vào từng property GA4 với quyền Viewer." actions={['Lưu GA4 →', 'Test kết nối', 'Xóa tất cả']} />
          {isAdmin && <Ga4Mapping mapping={mapping} domains={allDomains.map(d => d.hostname)} />}
        </div>
      </Card>

      <Card title="Keyword Planner API" sub="Research từ khóa: volume, CPC, độ khó" badge={<Badge>Chưa làm</Badge>}>
        <label className={fieldLabel}>API Key</label>
        <input disabled placeholder="kwp_live_..." className={`${input} mb-2.5 cursor-not-allowed`} />
        <button type="button" disabled className={off}>Lưu API Key →</button>
      </Card>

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
