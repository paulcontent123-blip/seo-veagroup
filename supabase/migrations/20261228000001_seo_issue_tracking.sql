-- Thay đổi 027: theo dõi từng lỗi SEO qua các lần quét (đã sửa, quay lại, sửa thế nào) để tính tỷ lệ đã sửa.
-- Chỉ thêm bảng và hàm, không đổi bảng cũ. Lui: drop function seo_tracking_summary(); drop table seo_issue_tracking;

create table seo_issue_tracking (
  site          text not null,
  code          text not null,
  path          text not null,
  severity      text not null check (severity in ('high', 'medium', 'low')),
  message       text not null default '',
  current       text,
  status        text not null default 'open' check (status in ('open', 'fixed', 'reopened')),
  first_seen    timestamptz not null,
  last_seen     timestamptz not null,
  fixed_at      timestamptz,
  reopened_at   timestamptz,
  reopen_count  int not null default 0 check (reopen_count >= 0),
  unseen_scans  int not null default 0 check (unseen_scans >= 0),
  fixed_via     text check (fixed_via is null or fixed_via in ('dashboard', 'ngoai')),
  override_id   uuid references seo_overrides(id) on delete set null,
  primary key (site, code, path),
  check ((status = 'fixed') = (fixed_at is not null))
);
create index seo_issue_tracking_site_status_idx on seo_issue_tracking (site, status);

alter table seo_issue_tracking enable row level security;
create policy seo_issue_tracking_read        on seo_issue_tracking for select to authenticated using (is_member());
create policy seo_issue_tracking_admin_write on seo_issue_tracking for all    to authenticated using (is_admin()) with check (is_admin());

grant select, insert, update, delete on seo_issue_tracking to authenticated;
grant all on seo_issue_tracking to service_role;

-- Tổng hợp cho trang Audit: mỗi web một dòng, để khỏi đọc cả bảng. Chạy theo quyền người gọi nên RLS vẫn áp.
create or replace function seo_tracking_summary()
returns table (site text, fixed bigint, open bigint, reopened bigint, high_fixed bigint, high_open bigint)
language sql stable security invoker as $$
  select t.site,
         count(*) filter (where t.status = 'fixed'),
         count(*) filter (where t.status in ('open', 'reopened')),
         count(*) filter (where t.status = 'reopened'),
         count(*) filter (where t.status = 'fixed' and t.severity = 'high'),
         count(*) filter (where t.status in ('open', 'reopened') and t.severity = 'high')
  from seo_issue_tracking t
  group by t.site
$$;
grant execute on function seo_tracking_summary() to authenticated, service_role;
