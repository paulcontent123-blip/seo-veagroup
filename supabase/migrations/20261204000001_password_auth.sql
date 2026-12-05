-- Spec 002: đăng nhập email/mật khẩu, tài khoản do Admin tạo, trạng thái và bảo vệ Admin cuối.
-- Không sửa migration init (đã áp dụng). Mọi thay đổi đi qua file này.

-- ───────── Cột mới cho profiles ─────────
create type account_status as enum ('active', 'disabled');

alter table profiles
  add column status               account_status not null default 'active',
  add column must_change_password boolean        not null default false,
  add column last_sign_in_at      timestamptz;

-- ───────── Bỏ ràng buộc domain, thay bằng "chỉ Admin tạo tài khoản" ─────────
drop trigger if exists trg_enforce_company_email on auth.users;
drop function if exists enforce_company_email();

-- Chặn ở mức DB: chỉ chấp nhận user do Admin tạo qua auth.admin (app_metadata chỉ service role
-- ghi được; user_metadata thì người đăng ký tự điền nên KHÔNG dùng). Nhờ vậy dù ai đó vô tình
-- bật lại "Allow new users to sign up", người lạ vẫn không tạo được tài khoản.
create function enforce_admin_provisioned() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.raw_app_meta_data->>'provisioned_by_admin', '') <> 'true' then
    raise exception 'Tài khoản chỉ do quản trị viên tạo';
  end if;
  return new;
end $$;

create trigger trg_enforce_admin_provisioned
  before insert on auth.users
  for each row execute function enforce_admin_provisioned();

create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  r app_role := case when new.raw_app_meta_data->>'role' = 'admin' then 'admin'::app_role else 'viewer'::app_role end;
begin
  insert into profiles (id, email, full_name, role, must_change_password)
  values (
    new.id, lower(new.email),
    coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name'),
    r,
    coalesce((new.raw_app_meta_data->>'must_change_password')::boolean, false)
  );
  return new;
end $$;

-- ───────── Quyền: chỉ tài khoản đang hoạt động ─────────
create or replace function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'admin' and status = 'active');
$$;

create or replace function is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and status = 'active');
$$;

-- ───────── Bảo vệ profiles ─────────
-- Không cho đổi id/email (email gắn với auth.users).
create function profiles_immutable_identity() returns trigger
language plpgsql as $$
begin
  if new.id <> old.id or new.email <> old.email then
    raise exception 'Không được đổi id hoặc email của tài khoản';
  end if;
  return new;
end $$;

create trigger trg_profiles_immutable_identity
  before update on profiles
  for each row execute function profiles_immutable_identity();

-- Không để hệ thống mất Admin cuối cùng đang hoạt động; Admin không tự vô hiệu hóa mình.
create function profiles_protect_admins() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  was_active_admin boolean := old.role = 'admin' and old.status = 'active';
  still_active_admin boolean := tg_op = 'UPDATE' and new.role = 'admin' and new.status = 'active';
begin
  if tg_op = 'UPDATE' and auth.uid() = old.id and new.status = 'disabled' then
    raise exception 'Không thể tự vô hiệu hóa tài khoản của chính mình';
  end if;
  if was_active_admin and not still_active_admin then
    if not exists (select 1 from profiles where role = 'admin' and status = 'active' and id <> old.id) then
      raise exception 'Không thể hạ quyền hoặc vô hiệu hóa quản trị viên cuối cùng';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

create trigger trg_profiles_protect_admins
  before update or delete on profiles
  for each row execute function profiles_protect_admins();

-- Ghi audit_log khi đổi vai trò/trạng thái (qua phiên của Admin nên auth.uid() có giá trị).
-- Tạo tài khoản và đặt lại mật khẩu dùng service role, do server action tự ghi audit (không ghi mật khẩu).
create function profiles_audit_changes() returns trigger
language plpgsql security definer set search_path = public as $$
declare d jsonb := '{}'::jsonb;
begin
  if new.role is distinct from old.role then
    d := d || jsonb_build_object('role', jsonb_build_object('from', old.role, 'to', new.role));
  end if;
  if new.status is distinct from old.status then
    d := d || jsonb_build_object('status', jsonb_build_object('from', old.status, 'to', new.status));
  end if;
  if d <> '{}'::jsonb then
    insert into audit_log (actor_id, action, entity, entity_id, diff)
    values (auth.uid(), 'user.update', 'profile', new.id::text, d || jsonb_build_object('email', new.email));
  end if;
  return new;
end $$;

create trigger trg_profiles_audit_changes
  after update on profiles
  for each row execute function profiles_audit_changes();
