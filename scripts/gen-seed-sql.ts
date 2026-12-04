// Sinh supabase/seed.sql từ src/lib/catalog.ts để danh sách domain chỉ có một nguồn sự thật.
// Chạy: npm run gen:seed
import { writeFileSync } from 'node:fs'
import { DISPLAY_NAMES, GROUPS } from '../src/lib/catalog'
import { DEFAULT_ALERT_PARAMS } from '../src/lib/rules/alerts'

const q = (s: string) => `'${s.replace(/'/g, "''")}'`
const out: string[] = ['-- Sinh tự động bởi scripts/gen-seed-sql.ts. KHÔNG sửa tay.', '']

out.push('insert into domain_groups (name, slug, sort_order) values')
out.push(GROUPS.map((g, i) => `  (${q(g.name)}, ${q(g.slug)}, ${i})`).join(',\n') + '\non conflict (slug) do nothing;', '')

out.push('insert into domains (hostname, display_name, group_id, gsc_site_url)')
out.push('select v.hostname, v.display_name, g.id, v.gsc_site_url from (values')
out.push(
  GROUPS.flatMap(g => g.domains.map(h => `  (${q(h)}, ${q(DISPLAY_NAMES[h] ?? h)}, ${q(g.slug)}, ${q('sc-domain:' + h)})`)).join(',\n'),
)
out.push(') as v(hostname, display_name, group_slug, gsc_site_url)')
out.push('join domain_groups g on g.slug = v.group_slug\non conflict (hostname) do nothing;', '')

out.push('insert into alert_rules (type, params) values')
out.push(Object.entries(DEFAULT_ALERT_PARAMS).map(([t, p]) => `  (${q(t)}, ${q(JSON.stringify(p))}::jsonb)`).join(',\n') + '\non conflict (type) do nothing;', '')

out.push("insert into app_settings (key, value) values ('sync_interval_hours', '6'::jsonb), ('gsc_queries_per_day', '60'::jsonb)\non conflict (key) do nothing;")
out.push("insert into integrations (provider) values ('gsc'), ('ga4'), ('dataforseo'), ('kwp') on conflict (provider) do nothing;", '')

writeFileSync('supabase/seed.sql', out.join('\n'))
console.log('Đã ghi supabase/seed.sql')
