// Nạp dữ liệu MOCK vào Supabase (ROADMAP P1). Mọi dòng ghi source='mock'.
// Chạy: npm run seed:mock   (cần .env.local có NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY)
import { createClient } from '@supabase/supabase-js'
import { addDays, iso, lastDataDate } from '../src/lib/dates'
import { generateGa4Daily, generateGscDaily, generateQueries, generateUptime, MOCK_DAYS, mockPropertyOf } from '../src/lib/mock/generator'

async function main() {
  if (process.env.APP_ENV === 'production') {
    throw new Error('Từ chối chạy: APP_ENV=production. Dữ liệu mock không được vào production.')
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('Thiếu NEXT_PUBLIC_SUPABASE_URL hoặc SUPABASE_SERVICE_ROLE_KEY')
  const sb = createClient(url, key, { auth: { persistSession: false } })

  const now = new Date()
  const end = lastDataDate(iso(now))
  const from = addDays(end, -(MOCK_DAYS - 1))
  const queriesPerDay = Number(process.env.MOCK_QUERIES_PER_DAY ?? 60)

  const { data: domains, error } = await sb.from('domains').select('id, hostname')
  if (error) throw error
  if (!domains?.length) throw new Error('Bảng domains trống. Chạy supabase/seed.sql trước.')

  const upsert = async (table: string, rows: object[], onConflict: string) => {
    for (let i = 0; i < rows.length; i += 1000) {
      const { error } = await sb.from(table).upsert(rows.slice(i, i + 1000), { onConflict })
      if (error) throw new Error(`${table}: ${error.message}`)
    }
  }

  // Property GA4 mô phỏng + mapping (nhóm Booking dùng chung 1 property)
  const props = new Map<string, string>()
  for (const d of domains) {
    const p = mockPropertyOf(d.hostname)
    if (p) props.set(p.propertyId, p.displayName)
  }
  await upsert('ga4_properties', [...props].map(([property_id, display_name]) => ({ property_id, display_name })), 'property_id')
  const { data: propRows } = await sb.from('ga4_properties').select('id, property_id')
  const propId = new Map((propRows ?? []).map(p => [p.property_id as string, p.id as string]))
  await upsert('ga4_property_domains', domains.flatMap(d => {
    const p = mockPropertyOf(d.hostname)
    return p ? [{ property_id: propId.get(p.propertyId), domain_id: d.id }] : []
  }), 'domain_id')

  let total = 0
  for (const d of domains) {
    const gsc = generateGscDaily(d.hostname, from, end, end)
    if (!gsc.length) continue
    const p = mockPropertyOf(d.hostname)
    await upsert('gsc_daily', gsc.map(r => ({
      domain_id: d.id, date: r.date, clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position, source: 'mock',
    })), 'domain_id,date')
    await upsert('gsc_queries', generateQueries(d.hostname, from, end, end, queriesPerDay).map(r => ({
      domain_id: d.id, date: r.date, query: r.query, clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position, source: 'mock',
    })), 'domain_id,date,query')
    await upsert('ga4_daily', generateGa4Daily(d.hostname, from, end, end).map(r => ({
      domain_id: d.id, date: r.date, property_id: p ? propId.get(p.propertyId) : null, sessions: r.sessions,
      total_users: r.totalUsers, new_users: r.newUsers, engaged_sessions: r.engagedSessions,
      engagement_rate: r.engagementRate, avg_session_duration: r.avgSessionDuration, source: 'mock',
    })), 'domain_id,date')
    total += gsc.length
    console.log(`✓ ${d.hostname}: ${gsc.length} ngày`)
  }

  // Uptime: xóa mock cũ rồi chèn lại để không phình bảng
  await sb.from('uptime_checks').delete().gte('id', 0)
  const up = domains.flatMap(d => generateUptime(d.hostname, now).map(u => ({
    domain_id: d.id, checked_at: u.checkedAt, status_code: u.statusCode, ok: u.ok, response_ms: u.responseMs,
  })))
  for (let i = 0; i < up.length; i += 1000) {
    const { error } = await sb.from('uptime_checks').insert(up.slice(i, i + 1000))
    if (error) throw new Error(`uptime_checks: ${error.message}`)
  }

  console.log(`Xong. ${total} dòng gsc_daily (source=mock).`)
}

main().catch(e => { console.error(e.message ?? e); process.exit(1) })
