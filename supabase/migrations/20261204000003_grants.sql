-- Cấp quyền Data API cho các vai trò. Supabase không còn tự cấp quyền trên bảng mới ở schema public,
-- nên thiếu file này mọi truy vấn (kể cả service_role) bị "permission denied for table ...".
-- RLS vẫn là lớp chặn chính: chỉ cấp tối thiểu cho authenticated, đúng với các policy đã có.

-- service_role (job cron, seed, bootstrap, quản lý người dùng): toàn quyền, bỏ qua RLS.
grant usage on schema public to service_role;
grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
alter default privileges in schema public grant all on tables    to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;

-- authenticated (người dùng đã đăng nhập): đọc mọi bảng có policy SELECT; ghi đúng các bảng có policy ghi.
grant usage on schema public to authenticated;
grant select on all tables in schema public to authenticated;
grant insert, update, delete on
  alert_rules, app_settings, domain_groups, domains, ga4_properties, ga4_property_domains
  to authenticated;                                  -- policy *_admin_write / *_admin (ALL)
grant update on alerts, profiles to authenticated;   -- alerts_admin_update, profiles_admin_write

-- anon: không có quyền nào trên dữ liệu (đăng nhập đi qua Auth, không cần bảng public).
revoke all on all tables    in schema public from anon;
revoke all on all sequences in schema public from anon;
