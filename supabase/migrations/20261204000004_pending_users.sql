-- Sửa cơ chế "chỉ Admin tạo tài khoản".
-- Bản trước kiểm app_metadata ngay trong trigger BEFORE INSERT trên auth.users, nhưng khi chạy thật
-- Supabase Auth tạo dòng user trước rồi mới gắn app_metadata, nên trigger từ chối cả người do Admin tạo
-- ("Database error creating new user").
-- Cách mới: server (service role) ghi một dòng vào `pending_users` TRƯỚC khi gọi auth.admin.createUser.
-- Trigger chỉ chấp nhận email có dòng chờ còn hạn, và lấy vai trò/cờ đổi mật khẩu từ dòng đó.
-- Không ai khác ghi được bảng này (RLS bật, không có policy, không cấp quyền cho anon/authenticated).

create table pending_users (
  email                text primary key,                       -- đã lower()
  role                 app_role not null default 'viewer',
  must_change_password boolean  not null default true,
  created_at           timestamptz not null default now()
);
alter table pending_users enable row level security;
revoke all on pending_users from anon, authenticated;
grant all on pending_users to service_role;

create or replace function enforce_admin_provisioned() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.email is null or not exists (
    select 1 from pending_users where email = lower(new.email) and created_at > now() - interval '10 minutes'
  ) then
    raise exception 'Tài khoản chỉ do quản trị viên tạo';
  end if;
  return new;
end $$;

create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare p pending_users%rowtype;
begin
  select * into p from pending_users where email = lower(new.email);
  insert into profiles (id, email, full_name, role, must_change_password)
  values (
    new.id, lower(new.email),
    coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name'),
    coalesce(p.role, 'viewer'::app_role),
    coalesce(p.must_change_password, false)
  );
  delete from pending_users where email = lower(new.email);
  delete from pending_users where created_at < now() - interval '1 day';   -- dọn dòng bỏ dở
  return new;
end $$;
