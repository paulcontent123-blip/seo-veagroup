-- Spec 005: quét SEO on-page và ghi đè tiêu đề/mô tả cho site mẫu.
-- `site` là hostname của domain, hoặc 'demo' cho site mẫu trong ứng dụng (không nằm trong bảng domains).

create table seo_scans (
  id          uuid primary key default gen_random_uuid(),
  site        text not null,
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  status      text not null default 'running' check (status in ('running', 'success', 'failed')),
  pages       int  not null default 0 check (pages >= 0),
  notes       jsonb not null default '[]'::jsonb,
  error       text,
  started_by  uuid references profiles(id) on delete set null
);
create index seo_scans_site_idx on seo_scans (site, started_at desc);

create table seo_pages (
  site          text not null,
  url           text not null,
  path          text not null,
  status        int check (status is null or status between 100 and 599),
  error         text,
  title         text,
  description   text,
  h1            jsonb not null default '[]'::jsonb,
  canonical     text,
  robots        text,
  og_title      text,
  has_og_image  boolean not null default false,
  jsonld        jsonb not null default '[]'::jsonb,
  images        int not null default 0,
  images_no_alt int not null default 0,
  text_sample   text not null default '',
  scanned_at    timestamptz not null default now(),
  primary key (site, url)
);

create table seo_overrides (
  id          uuid primary key default gen_random_uuid(),
  site        text not null check (site = 'demo'),          -- v1: chỉ site mẫu được áp dụng
  path        text not null check (path like '/%'),
  field       text not null check (field in ('title', 'description')),
  original    text,
  value       text not null check (
    value !~ '[<>]' and char_length(value) >= 1
    and char_length(value) <= case when field = 'title' then 70 else 170 end),
  status      text not null default 'applied' check (status in ('applied', 'reverted')),
  applied_by  uuid references profiles(id) on delete set null,
  applied_at  timestamptz not null default now(),
  reverted_at timestamptz
);
create unique index seo_overrides_one_applied on seo_overrides (site, path, field) where status = 'applied';

alter table seo_scans     enable row level security;
alter table seo_pages     enable row level security;
alter table seo_overrides enable row level security;

create policy seo_scans_read          on seo_scans     for select to authenticated using (is_member());
create policy seo_scans_admin_write   on seo_scans     for all    to authenticated using (is_admin()) with check (is_admin());
create policy seo_pages_read          on seo_pages     for select to authenticated using (is_member());
create policy seo_pages_admin_write   on seo_pages     for all    to authenticated using (is_admin()) with check (is_admin());
create policy seo_overrides_read      on seo_overrides for select to authenticated using (is_member());
create policy seo_overrides_insert    on seo_overrides for insert to authenticated with check (is_admin());
create policy seo_overrides_update    on seo_overrides for update to authenticated using (is_admin()) with check (is_admin());

grant select, insert, update, delete on seo_scans, seo_pages to authenticated;
grant select, insert, update on seo_overrides to authenticated;   -- không xóa lịch sử
grant all on seo_scans, seo_pages, seo_overrides to service_role;
