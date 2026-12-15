-- Cho phép sửa thêm canonical, meta robots và thẻ chia sẻ (thay đổi 011). Chỉ đổi ràng buộc, không đụng dữ liệu.
-- Giá trị bị giới hạn để không bao giờ chặn Google: canonical chỉ 'self' (chính trang), robots chỉ 'index'.
do $$
declare c text;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.seo_overrides'::regclass and contype = 'c'
      and (pg_get_constraintdef(oid) ~ '\mfield\M' or pg_get_constraintdef(oid) ~ '\mvalue\M')
  loop
    execute format('alter table public.seo_overrides drop constraint %I', c);
  end loop;
end $$;

alter table public.seo_overrides add constraint seo_overrides_field_check
  check (field in ('title', 'description', 'canonical', 'robots', 'share'));

alter table public.seo_overrides add constraint seo_overrides_value_check
  check (value !~ '[<>]' and char_length(value) >= 1 and case field
    when 'title' then char_length(value) <= 70
    when 'description' then char_length(value) <= 170
    when 'canonical' then value = 'self'
    when 'robots' then value = 'index'
    when 'share' then value = 'auto'
    else false
  end);
