-- Lịch tự chạy (thay đổi 008). Địa chỉ web và secret nằm trong Vault, KHÔNG nằm trong file này:
--   select vault.create_secret('https://<địa-chỉ-web>', 'app_base_url');
--   select vault.create_secret('<CRON_SECRET trùng với Vercel>', 'cron_secret');
-- Tắt: select cron.unschedule('vea-sync'); select cron.unschedule('vea-uptime');
create extension if not exists pg_cron;
create extension if not exists pg_net;

create or replace function public.call_app_cron(p_path text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_url text; v_secret text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'app_base_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'cron_secret';
  if v_url is null or v_secret is null then
    raise warning 'Chưa có app_base_url hoặc cron_secret trong Vault, bỏ qua %', p_path;
    return null;
  end if;
  return net.http_get(
    url := rtrim(v_url, '/') || p_path,
    headers := jsonb_build_object('authorization', 'Bearer ' || v_secret),
    timeout_milliseconds := 290000
  );
end $$;
revoke all on function public.call_app_cron(text) from public, anon, authenticated;

-- Giờ của pg_cron là UTC: 23:00 và 05:00 UTC = 06:00 và 12:00 giờ Việt Nam.
select cron.schedule('vea-sync', '0 23,5 * * *', $$select public.call_app_cron('/api/cron/sync')$$);
select cron.schedule('vea-uptime', '*/5 * * * *', $$select public.call_app_cron('/api/cron/uptime')$$);
-- Nhật ký chạy lịch tự phình: giữ 7 ngày.
select cron.schedule('vea-cron-cleanup', '30 20 * * 0', $$delete from cron.job_run_details where end_time < now() - interval '7 days'$$);
