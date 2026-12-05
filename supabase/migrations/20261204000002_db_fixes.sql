-- Sửa lỗi logic phát hiện khi review schema (xem docs/changes/002 review).
-- Không sửa migration đã có; mọi thay đổi nằm ở file này.

-- ═══ 1. Khóa ngoại tới profiles/ga4_properties: xóa user/property không bị chặn ═══
-- Tên ràng buộc do Postgres tự đặt; tra theo cột để không phụ thuộc quy ước đặt tên.
do $$
declare r record;
begin
  for r in
    select c.conrelid::regclass as tbl, c.conname, a.attname as col, c.confrelid::regclass as ref
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and array_length(c.conkey, 1) = 1
      and (c.conrelid::regclass::text, a.attname) in (
        ('audit_log','actor_id'), ('alerts','acked_by'),
        ('competitor_runs','created_by'), ('kw_research_runs','created_by'),
        ('ga4_daily','property_id'))
  loop
    execute format('alter table %s drop constraint %I', r.tbl, r.conname);
    execute format('alter table %s add constraint %I foreign key (%I) references %s(id) on delete set null',
                   r.tbl, r.conname, r.col, r.ref);
  end loop;
end $$;

-- ═══ 2. Race condition khi hai Admin hạ quyền nhau cùng lúc ═══
-- Khóa tư vấn theo transaction: các thay đổi vai trò/trạng thái của Admin chạy tuần tự, nên
-- câu kiểm tra "còn Admin khác không" luôn thấy kết quả đã commit của giao dịch trước.
create or replace function profiles_protect_admins() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  was_active_admin boolean := old.role = 'admin' and old.status = 'active';
  still_active_admin boolean := tg_op = 'UPDATE' and new.role = 'admin' and new.status = 'active';
begin
  if tg_op = 'UPDATE' and auth.uid() = old.id and new.status = 'disabled' then
    raise exception 'Không thể tự vô hiệu hóa tài khoản của chính mình';
  end if;
  if was_active_admin and not still_active_admin then
    perform pg_advisory_xact_lock(hashtext('profiles_admins'));
    if not exists (select 1 from profiles where role = 'admin' and status = 'active' and id <> old.id) then
      raise exception 'Không thể hạ quyền hoặc vô hiệu hóa quản trị viên cuối cùng';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

-- ═══ 4. Chỉ mục ═══
-- Truy vấn tổng hợp lọc theo date trên mọi domain; khóa chính (domain_id, date) không phục vụ được.
create index if not exists gsc_daily_date_idx   on gsc_daily (date);
create index if not exists ga4_daily_date_idx   on ga4_daily (date);
-- Job xóa dữ liệu quá hạn xóa theo ngày / theo thời điểm kiểm tra.
create index if not exists gsc_queries_date_idx on gsc_queries (date);
create index if not exists uptime_checks_checked_at_idx on uptime_checks (checked_at);

-- ═══ 5. Ràng buộc dữ liệu ═══
-- Dữ liệu sai (lỗi provider) bị từ chối ngay ở DB thay vì lặng lẽ lưu rồi hiển thị số vô lý.
-- Lưu ý: nếu dữ liệu thật vi phạm, job đồng bộ của domain đó sẽ báo lỗi (partial) chứ không ghi số sai.
alter table gsc_daily
  add constraint gsc_daily_values_chk check (
    clicks >= 0 and impressions >= 0 and clicks <= impressions
    and ctr >= 0 and ctr <= 1 and position >= 0);

alter table gsc_queries
  add constraint gsc_queries_values_chk check (
    clicks >= 0 and impressions >= 0 and clicks <= impressions
    and ctr >= 0 and ctr <= 1 and position >= 0);

alter table ga4_daily
  add constraint ga4_daily_values_chk check (
    sessions >= 0 and total_users >= 0 and new_users >= 0
    and new_users <= total_users and engaged_sessions >= 0 and engaged_sessions <= sessions
    and engagement_rate >= 0 and engagement_rate <= 1 and avg_session_duration >= 0);

alter table uptime_checks
  add constraint uptime_checks_values_chk check (
    (status_code is null or status_code between 100 and 599) and (response_ms is null or response_ms >= 0));

alter table alerts
  add constraint alerts_type_chk check (type in ('click_drop','position_drop','slow_response','site_down','index_drop')),
  add constraint alerts_period_chk check (period_start is null or period_end is null or period_end >= period_start);

alter table alert_rules
  add constraint alert_rules_type_chk check (type in ('click_drop','position_drop','slow_response','site_down','index_drop'));

alter table sync_runs
  add constraint sync_runs_status_chk check (status in ('running','success','partial','failed')),
  add constraint sync_runs_rows_chk check (rows_upserted >= 0),
  add constraint sync_runs_time_chk check (finished_at is null or finished_at >= started_at);

alter table integrations
  add constraint integrations_status_chk check (status in ('not_configured','ok','error'));

alter table kw_research_runs
  add constraint kw_research_runs_kind_chk check (kind in ('ideas','competitor')),
  add constraint kw_research_runs_credits_chk check (credits_used >= 0);

alter table competitor_runs
  add constraint competitor_runs_count_chk check (cardinality(competitors) between 1 and 3),
  add constraint competitor_runs_credits_chk check (credits_used >= 0);

alter table api_usage
  add constraint api_usage_values_chk check (calls >= 0 and credits >= 0);
