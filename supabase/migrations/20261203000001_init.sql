-- VEA SEO Dashboard — schema khởi tạo (ROADMAP mục 3)
-- Mọi bảng bật RLS. Ghi dữ liệu GSC/GA4/uptime/alerts do job dùng service role (bỏ qua RLS).

create extension if not exists pgcrypto;

-- ───────── Kiểu enum ─────────
create type app_role        as enum ('viewer', 'admin');
create type domain_status   as enum ('active', 'archived');
create type alert_severity  as enum ('critical', 'high', 'medium');
create type alert_status    as enum ('open', 'acked', 'resolved');
create type data_source     as enum ('mock', 'gsc', 'ga4');
create type provider_name   as enum ('gsc', 'ga4', 'dataforseo', 'kwp');

-- ───────── Người dùng ─────────
create table profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  email      text not null unique,
  full_name  text,
  role       app_role not null default 'viewer',
  created_at timestamptz not null default now()
);

-- Chỉ cho email @veagroup.global đăng ký (chặn ở mức DB, không chỉ ở giao diện)
create function enforce_company_email() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if lower(new.email) not like '%@veagroup.global' then
    raise exception 'Email ngoài domain veagroup.global không được phép đăng nhập';
  end if;
  return new;
end $$;

create trigger trg_enforce_company_email
  before insert on auth.users
  for each row execute function enforce_company_email();

create function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name'));
  return new;
end $$;

create trigger trg_handle_new_user
  after insert on auth.users
  for each row execute function handle_new_user();

create function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'admin');
$$;

create function is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid());
$$;

-- ───────── Danh mục ─────────
create table domain_groups (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique,
  slug       text not null unique,
  sort_order int  not null default 0
);

create table domains (
  id                uuid primary key default gen_random_uuid(),
  hostname          text not null unique,
  display_name      text not null,
  group_id          uuid not null references domain_groups(id),
  gsc_site_url      text,
  status            domain_status not null default 'active',
  deployed_override boolean,               -- null = tự động
  created_at        timestamptz not null default now()
);
create index on domains (group_id);

create table ga4_properties (
  id           uuid primary key default gen_random_uuid(),
  property_id  text not null unique,
  display_name text not null
);

create table ga4_property_domains (
  property_id uuid not null references ga4_properties(id) on delete cascade,
  domain_id   uuid not null unique references domains(id) on delete cascade,
  primary key (property_id, domain_id)
);

create table alert_rules (
  id      uuid primary key default gen_random_uuid(),
  type    text not null unique,
  params  jsonb not null default '{}'::jsonb,
  enabled boolean not null default true
);

create table app_settings (
  key   text primary key,
  value jsonb not null
);

create table integrations (
  id              uuid primary key default gen_random_uuid(),
  provider        provider_name not null unique,
  status          text not null default 'not_configured',
  last_ok_at      timestamptz,
  last_error      text,
  vault_secret_id uuid                       -- tham chiếu Vault, KHÔNG chứa secret
);

-- ───────── Dữ liệu theo thời gian ─────────
create table gsc_daily (
  domain_id   uuid not null references domains(id) on delete cascade,
  date        date not null,
  clicks      int  not null,
  impressions int  not null,
  ctr         numeric(8,6) not null,
  position    numeric(6,2) not null,
  source      data_source not null,
  primary key (domain_id, date)
);

create table gsc_queries (
  domain_id   uuid not null references domains(id) on delete cascade,
  date        date not null,
  query       text not null,
  clicks      int  not null,
  impressions int  not null,
  ctr         numeric(8,6) not null,
  position    numeric(6,2) not null,
  source      data_source not null,
  primary key (domain_id, date, query)
);

create table ga4_daily (
  domain_id            uuid not null references domains(id) on delete cascade,
  date                 date not null,
  property_id          uuid references ga4_properties(id),
  sessions             int  not null,
  total_users          int  not null,
  new_users            int  not null,
  engaged_sessions     int  not null,
  engagement_rate      numeric(6,4) not null,
  avg_session_duration numeric(8,2) not null,
  source               data_source not null,
  primary key (domain_id, date)
);

create table uptime_checks (
  id          bigint generated always as identity primary key,
  domain_id   uuid not null references domains(id) on delete cascade,
  checked_at  timestamptz not null,
  status_code int,
  ok          boolean not null,
  response_ms int,
  error       text
);
create index on uptime_checks (domain_id, checked_at desc);

-- ───────── Vận hành ─────────
create table alerts (
  id           uuid primary key default gen_random_uuid(),
  domain_id    uuid not null references domains(id) on delete cascade,
  type         text not null,
  severity     alert_severity not null,
  message      text not null,
  metrics      jsonb not null default '{}'::jsonb,
  period_start date,
  period_end   date,
  status       alert_status not null default 'open',
  created_at   timestamptz not null default now(),
  acked_by     uuid references profiles(id),
  acked_at     timestamptz
);
-- Không trùng: mỗi (domain, loại) chỉ có tối đa một cảnh báo đang mở/đã xác nhận
create unique index alerts_one_active_per_type
  on alerts (domain_id, type) where status in ('open', 'acked');

create table sync_runs (
  id            uuid primary key default gen_random_uuid(),
  provider      text not null,
  started_at    timestamptz not null default now(),
  finished_at   timestamptz,
  status        text not null default 'running',   -- running|success|partial|failed
  rows_upserted int not null default 0,
  error         text,
  triggered_by  text not null default 'cron'
);

create table competitor_runs (
  id             uuid primary key default gen_random_uuid(),
  your_domain_id uuid references domains(id),
  competitors    text[] not null,
  result         jsonb not null,
  credits_used   numeric not null default 0,
  created_by     uuid references profiles(id),
  created_at     timestamptz not null default now()
);

create table kw_research_runs (
  id           uuid primary key default gen_random_uuid(),
  kind         text not null,
  seed         text not null,
  result       jsonb not null,
  credits_used numeric not null default 0,
  created_by   uuid references profiles(id),
  created_at   timestamptz not null default now()
);

create table api_usage (
  provider provider_name not null,
  day      date not null,
  calls    int not null default 0,
  credits  numeric not null default 0,
  primary key (provider, day)
);

create table audit_log (
  id         bigint generated always as identity primary key,
  actor_id   uuid references profiles(id),
  action     text not null,
  entity     text not null,
  entity_id  text,
  diff       jsonb,
  created_at timestamptz not null default now()
);

-- ───────── RLS ─────────
do $$
declare t text;
begin
  foreach t in array array[
    'profiles','domain_groups','domains','ga4_properties','ga4_property_domains','alert_rules',
    'app_settings','integrations','gsc_daily','gsc_queries','ga4_daily','uptime_checks','alerts',
    'sync_runs','competitor_runs','kw_research_runs','api_usage','audit_log'
  ] loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;

-- Thành viên (đã có profile) được ĐỌC dữ liệu
do $$
declare t text;
begin
  foreach t in array array[
    'domain_groups','domains','ga4_properties','ga4_property_domains','alert_rules','gsc_daily',
    'gsc_queries','ga4_daily','uptime_checks','alerts','sync_runs','competitor_runs',
    'kw_research_runs','api_usage'
  ] loop
    execute format('create policy %I on %I for select to authenticated using (is_member())', t || '_read', t);
  end loop;
end $$;

-- Admin được GHI cấu hình
do $$
declare t text;
begin
  foreach t in array array['domain_groups','domains','ga4_properties','ga4_property_domains','alert_rules'] loop
    execute format('create policy %I on %I for all to authenticated using (is_admin()) with check (is_admin())', t || '_admin_write', t);
  end loop;
end $$;

-- Admin được đổi trạng thái cảnh báo
create policy alerts_admin_update on alerts for update to authenticated using (is_admin()) with check (is_admin());

-- profiles: mỗi người xem dòng của mình, admin xem và sửa tất cả
create policy profiles_self_read   on profiles for select to authenticated using (id = auth.uid() or is_admin());
create policy profiles_admin_write on profiles for update to authenticated using (is_admin()) with check (is_admin());

-- app_settings: thành viên đọc, admin ghi
create policy app_settings_read  on app_settings for select to authenticated using (is_member());
create policy app_settings_admin on app_settings for all    to authenticated using (is_admin()) with check (is_admin());

-- integrations: admin chỉ thấy trạng thái (bảng này không chứa secret). Viewer không thấy.
create policy integrations_admin_read on integrations for select to authenticated using (is_admin());

-- audit_log: chỉ admin đọc. Ghi do server (service role).
create policy audit_admin_read on audit_log for select to authenticated using (is_admin());
