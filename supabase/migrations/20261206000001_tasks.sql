-- Spec 004: việc cần làm (giao việc từ cảnh báo / gợi ý SEO), xử lý cảnh báo, danh bạ thành viên.

-- ═══ Việc cần làm ═══
create table tasks (
  id          uuid primary key default gen_random_uuid(),
  domain_id   uuid not null references domains(id) on delete cascade,
  source      text not null default 'manual' check (source in ('alert', 'seo_action', 'manual')),
  alert_id    uuid references alerts(id) on delete set null,
  action_key  text check (action_key is null or char_length(action_key) <= 50),
  title       text not null check (char_length(title) between 3 and 200),
  description text not null default '' check (char_length(description) <= 2000),
  assignee_id uuid references profiles(id) on delete set null,
  due_date    date,
  status      text not null default 'open' check (status in ('open', 'in_progress', 'done', 'cancelled')),
  result_note text check (result_note is null or char_length(result_note) <= 2000),
  done_on     date,                                    -- ngày thực tế đã sửa, mốc để đo trước/sau
  created_by  uuid references profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check ((status = 'done') = (done_on is not null))
);
create index tasks_status_idx   on tasks (status);
create index tasks_assignee_idx on tasks (assignee_id) where assignee_id is not null;
create index tasks_domain_idx   on tasks (domain_id);

create function tasks_touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
create trigger trg_tasks_touch before update on tasks
  for each row execute function tasks_touch_updated_at();

alter table tasks enable row level security;
create policy tasks_read          on tasks for select to authenticated using (is_member());
create policy tasks_admin_insert  on tasks for insert to authenticated with check (is_admin());
create policy tasks_admin_update  on tasks for update to authenticated using (is_admin()) with check (is_admin());
-- Không có policy DELETE: việc không bị xóa, chỉ chuyển sang 'cancelled'.

-- Quyền tường minh (Supabase không còn tự cấp), RLS vẫn là lớp chặn chính.
grant select, insert, update on tasks to authenticated;
grant all on tasks to service_role;

-- ═══ Cảnh báo: ghi người/thời điểm đóng ═══
alter table alerts
  add column resolved_at timestamptz,
  add column resolved_by uuid references profiles(id) on delete set null;   -- null + resolved_at = hệ thống tự đóng

-- ═══ Danh bạ thành viên (để chọn người nhận việc, hiển thị tên) ═══
-- Viewer chỉ đọc được hồ sơ của chính mình (RLS profiles), nên cần hàm riêng, chỉ trả id + email của tài khoản đang hoạt động.
create function member_directory() returns table (id uuid, email text)
language sql stable security definer set search_path = public as $$
  select p.id, p.email from profiles p where p.status = 'active' and is_member() order by p.email;
$$;
revoke all on function member_directory() from public;
grant execute on function member_directory() to authenticated, service_role;
