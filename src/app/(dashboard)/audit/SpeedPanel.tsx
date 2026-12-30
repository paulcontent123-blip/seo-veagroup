import Link from 'next/link'
import { Panel } from '@/components/ui'
import { fmtDateTime } from '@/lib/format'
import { selectPages } from '@/lib/jobs/speed'
import { pageHref, readablePath } from '@/lib/seo/by-page'
import { type AuditPage, pageKey } from '@/lib/seo/google-facts'
import { HOW_TO } from '@/lib/seo/rules'
import { CLS_BAD, CLS_OK, heavyImages, imageName, LCP_OK_MS, LCP_SLOW_MS, type SpeedSample, speedState } from '@/lib/seo/speed-facts'
import { MeasureSpeedButton } from './forms'

const decimal = (n: number, digits: number) => n.toFixed(digits).replace('.', ',')
const METRICS = [
  { key: 'lcpMs', code: 'speed_lcp', label: 'Hiện nội dung chính', ok: LCP_OK_MS, bad: LCP_SLOW_MS, words: ['Tốt', 'Hơi chậm', 'Chậm'], show: (v: number) => `${decimal(v / 1000, 1)} giây` },
  { key: 'cls', code: 'speed_cls', label: 'Giật, nhảy bố cục', ok: CLS_OK, bad: CLS_BAD, words: ['Tốt', 'Hơi nhảy', 'Nhảy nhiều'], show: (v: number) => decimal(v, 2) },
] as const
type Metric = (typeof METRICS)[number]

const levelOf = (m: Metric, v: number) => (v > m.bad ? { cls: 'text-bad', text: m.words[2] } : v > m.ok ? { cls: 'text-warn', text: m.words[1] } : { cls: 'text-ok', text: m.words[0] })

// Điểm, FCP, TBT chỉ để xem (035, mục 4.6), không sinh lỗi. Ngưỡng theo Google Lighthouse.
const GRADES = [{ cls: 'text-ok', text: 'Tốt' }, { cls: 'text-warn', text: 'Cần cải thiện' }, { cls: 'text-bad', text: 'Kém' }]
const scoreGrade = (v: number) => GRADES[v >= 90 ? 0 : v >= 50 ? 1 : 2]
const EXTRAS = [
  { key: 'fcpMs', label: 'Thấy chữ hoặc hình đầu tiên', ok: 1800, bad: 3000, // Làm tròn lên tới 0,01 giây để số hiện ra không mâu thuẫn với mức (1.835 ms không thành "1,8 giây").
    show: (v: number) => `${decimal(Math.ceil(v / 10) / 100, v % 100 ? 2 : 1)} giây`,
    help: 'FCP: khách nhìn màn hình trống bao lâu trước khi có thứ đầu tiên hiện ra.' },
  { key: 'tbtMs', label: 'Trang bị đơ khi đang tải', ok: 200, bad: 600, show: (v: number) => `${v} ms`,
    help: 'TBT: tổng thời gian trang đang bận nên bấm vào chưa phản hồi (1000 ms là 1 giây).' },
] as const

function Graded({ label, value, show, grade }: { label: string; value: number | null; show: (v: number) => string; grade: (v: number) => { cls: string; text: string } }) {
  return (
    <>
      <span className="text-muted">{label}: </span>
      {value === null ? <span className="text-muted">chưa có dữ liệu</span> : <span className={`font-semibold ${grade(value).cls}`}>{show(value)} · {grade(value).text}</span>}
    </>
  )
}

/** Riêng một chỉ số: lần đo gần nhất vượt mức mà chưa có lần thứ hai xác nhận. */
const awaitsSecond = (samples: SpeedSample[], key: Metric['key']) =>
  speedState(samples.map(s => ({ ...s, [key === 'lcpMs' ? 'cls' : 'lcpMs']: null }))).unconfirmed

/** Các trang job đo sẽ chọn (cùng cách chọn), thêm các trang khác đã có số đo. */
function rowsOf(site: string, pages: AuditPage[]): AuditPage[] {
  const ok = pages.filter(p => p.status === 200 && !p.error)
  const clicks = new Map(ok.map(p => [pageKey(p.url), (p.google?.queries ?? []).reduce((n, q) => n + q.clicks, 0)]))
  const byUrl = new Map(pages.map(p => [p.url, p]))
  const selected = selectPages(ok.map(p => ({ site, url: p.url, path: p.path })), clicks, ok.flatMap(p => p.speed ?? []))
  const urls = new Set([...selected.map(c => c.url), ...pages.filter(p => p.speed?.length).map(p => p.url)])
  return [...urls].map(url => byUrl.get(url)!)
}

const TITLE = 'Tốc độ mở trang trên điện thoại'
const SUB = 'Google mở thử từng trang bằng điện thoại giả lập mạng chậm. Đây là số đo thử để tìm chỗ sửa, không phải tốc độ khách ở Việt Nam.'

function SpeedHelp({ single }: { single?: boolean }) {
  return (
    <details className="border-b border-line px-4 py-2 text-xs">
      <summary className="cursor-pointer text-accent">Các số này là gì, sửa thế nào?</summary>
      <ul className="mt-1 list-disc space-y-1 pl-4 text-muted">
        <li><b>Điểm tốc độ</b> (0 đến 100): Google chấm chung cho cả trang. Tốt từ 90, kém khi dưới 50. Điểm này chỉ để xem, không sinh lỗi.</li>
        <li><b>Hiện nội dung chính</b> (Google gọi là LCP): khách chờ bao lâu thì thấy ảnh hoặc khối chữ lớn nhất. Tốt khi tối đa {decimal(LCP_OK_MS / 1000, 1)} giây, chậm khi trên {decimal(LCP_SLOW_MS / 1000, 1)} giây.</li>
        <li><b>Giật, nhảy bố cục</b> (CLS): nội dung bị xô đi khi đang tải, khách dễ bấm nhầm. Số càng nhỏ càng tốt, tốt khi tối đa {decimal(CLS_OK, 1)}.</li>
        <li><b>Sửa:</b> hệ thống không tự sửa được, người làm web phải sửa.{!single && ' Bấm vào từng trang bên dưới để xem việc cần làm.'}</li>
        <li>Số mỗi lần đo có thể khác nhau, nên chỉ báo lỗi khi hai lần đo cách nhau ít nhất 12 giờ cùng vượt mức.</li>
      </ul>
    </details>
  )
}

/** Khối tốc độ của đúng một trang, dùng ở trang chi tiết: cùng cách trình bày, chi tiết mở sẵn. */
export function PageSpeedPanel({ site, page }: { site: string; page: AuditPage }) {
  return (
    <Panel title={TITLE} sub={SUB}>
      <SpeedHelp single />
      <ul><SpeedRow site={site} page={page} single /></ul>
    </Panel>
  )
}

/** Khối "Tốc độ" của một web (035). Chỉ đọc số đã lưu, không gọi Google khi mở trang. */
export function SpeedPanel({ site, pages, isAdmin }: { site: string; pages: AuditPage[]; isAdmin: boolean }) {
  const rows = rowsOf(site, pages)
  return (
    <Panel title={TITLE} sub={SUB}
      action={isAdmin ? <MeasureSpeedButton site={site} /> : undefined}>
      <SpeedHelp />
      {rows.length === 0 ? (
        <p className="px-4 py-3 text-xs text-muted">Chưa có số đo: chưa có trang nào quét được.</p>
      ) : (
        <ul>{rows.map(p => <SpeedRow key={p.url} site={site} page={p} />)}</ul>
      )}
    </Panel>
  )
}

function SpeedRow({ site, page, single }: { site: string; page: AuditPage; single?: boolean }) {
  const samples = page.speed ?? []   // mới nhất đứng trước
  const good = samples.find(s => !s.error)
  const failed = samples[0]?.error ? samples[0] : null
  const field = good?.field
  const heavy = heavyImages(good?.images ?? [])

  return (
    <li className="border-b border-line/60 text-xs last:border-0">
      <details className="group" open={single}>
        <summary className="flex cursor-pointer list-none flex-wrap items-baseline gap-x-4 gap-y-1 px-4 py-2 hover:bg-line/30">
          <span className="text-muted group-open:hidden">▸</span><span className="hidden text-muted group-open:inline">▾</span>
          <span className="min-w-0 flex-1 basis-40 break-all font-semibold">{readablePath(page.path)}</span>
          {good && (
            <span className="tabular basis-44">
              <Graded label="Điểm tốc độ" value={good.performance} show={String} grade={scoreGrade} />
            </span>
          )}
          {good ? METRICS.map(m => {
            const value = good[m.key]
            const level = value === null ? null : levelOf(m, value)
            return (
              <span key={m.key} className="tabular basis-52">
                <span className="text-muted">{m.label}: </span>
                {value === null ? <span className="text-muted">chưa có dữ liệu</span> : <span className={`font-semibold ${level!.cls}`}>{m.show(value)} · {level!.text}</span>}
                {value !== null && value > m.ok && awaitsSecond(samples, m.key) && <span className="text-muted"> · chờ đo lần hai</span>}
              </span>
            )
          }) : <span className="text-muted">chưa có số đo</span>}
          {failed && <span className="text-warn">lần đo mới nhất bị lỗi</span>}
        </summary>

        <div className="space-y-2 px-8 pb-3">
          {failed && <p className="break-words text-warn">Lần đo lúc {fmtDateTime(failed.testedAt)} bị lỗi: {failed.error}</p>}

          {good && EXTRAS.map(m => (
            <p key={m.key} className="tabular">
              <Graded label={m.label} value={good[m.key] ?? null} show={m.show} grade={v => GRADES[v > m.bad ? 2 : v > m.ok ? 1 : 0]} />
              <span className="block text-muted">{m.help} Tốt khi tối đa {m.show(m.ok)}, kém khi trên {m.show(m.bad)}. Chỉ để xem.</span>
            </p>
          ))}

          {good && METRICS.map(m => {
            const value = good[m.key]
            // Lần thành công liền trước có số này, để xem xu hướng (khác cặp cách 12 giờ mà luật dùng).
            const before = samples.slice(samples.indexOf(good) + 1).find(s => !s.error && s[m.key] !== null)
            return (
              <p key={m.key}>
                <span className="text-muted">{m.label}, lần đo trước: {before ? `${m.show(before[m.key]!)} (${fmtDateTime(before.testedAt)})` : 'chưa có'}.</span>
                {value !== null && value > m.ok && <span className="block">Cách sửa: {HOW_TO[m.code]}</span>}
              </p>
            )
          })}

          {good && good.tips.length > 0 && (
            <div>
              <div className="text-muted">Google gợi ý làm trước:</div>
              <ul className="list-disc pl-4">{good.tips.slice(0, 3).map(t => <li key={t.id} className="break-words">{t.title}</li>)}</ul>
            </div>
          )}

          {heavy.length > 0 && (
            <p className="break-words">
              <span className="text-muted">{heavy.length} ảnh trên 100 KB, nên nén lại: </span>
              {heavy.slice(0, 3).map(i => `${imageName(i.url)} (${Math.ceil(i.bytes / 1024)} KB)`).join(', ')}{heavy.length > 3 ? '…' : ''}
            </p>
          )}

          {field && (
            <p className="tabular text-muted">
              Số của khách thật (Google thu thập, để tham khảo): {METRICS.map(m => `${m.label.toLowerCase()} ${field[m.key] === null ? 'chưa có dữ liệu' : m.show(field[m.key]!)}`).join(' · ')}
            </p>
          )}

          {(good || !single) && (
            <p className="text-muted">
              {good && <>Đo lúc {fmtDateTime(good.testedAt)}</>}
              {good && !single && ' · '}
              {!single && <Link href={pageHref(site, page.path)} className="text-accent hover:underline">Xem toàn bộ lỗi của trang này</Link>}
            </p>
          )}
        </div>
      </details>
    </li>
  )
}
