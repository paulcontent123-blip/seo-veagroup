-- Thêm xemtarot.com.vn và bookingkoc.com.vn vào danh sách web được sửa từ dashboard (thay đổi 014).
-- Chỉ đổi ràng buộc, không đụng dữ liệu. Web nào chưa cài gói nhận sửa đổi thì vẫn chưa có sửa đổi nào.
do $$
declare c text;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.seo_overrides'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) ~ '\msite\M'
      and pg_get_constraintdef(oid) !~ '\mpath\M'
  loop
    execute format('alter table public.seo_overrides drop constraint %I', c);
  end loop;
end $$;

alter table public.seo_overrides add constraint seo_overrides_site_check
  check (site in ('demo', 'suaembe.com', 'xemtarot.com.vn', 'bookingkoc.com.vn'));
