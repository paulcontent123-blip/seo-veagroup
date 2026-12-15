-- Cho phép lưu sửa đổi của web thật đầu tiên: suaembe.com (thay đổi 012). Chỉ đổi ràng buộc, không đụng dữ liệu.
-- Thêm web khác = thêm vào danh sách dưới đây (và vào FIXABLE_SITES trong code) sau khi web đó đã cài gói nhận sửa đổi.
do $$
declare c text;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.seo_overrides'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) ~ '\msite\M'
  loop
    execute format('alter table public.seo_overrides drop constraint %I', c);
  end loop;
end $$;

alter table public.seo_overrides add constraint seo_overrides_site_check
  check (site in ('demo', 'suaembe.com'));

-- Đường dẫn: web mẫu như cũ, web thật chỉ nhận ký tự thường gặp trong URL.
alter table public.seo_overrides drop constraint if exists seo_overrides_path_check;
alter table public.seo_overrides add constraint seo_overrides_path_check
  check (case when site = 'demo' then path ~ '^/demo-site(/[a-z0-9-]+)?$'
              else path ~ '^/[A-Za-z0-9/._~%-]{0,200}$' and path !~ '\.\.' end);
