-- Lưu API key keywordplanner.vn trong Supabase Vault (mã hóa). Chỉ service_role gọi được.
-- Cùng kiểu với 20261208000001_google_secret.sql. Chỉ thêm hàm, không đổi bảng.
-- Gỡ: drop function set_kwp_secret(text), get_kwp_secret(), delete_kwp_secret();
--      delete from vault.secrets where name = 'kwp_api_key';

create function set_kwp_secret(p_secret text) returns void
language plpgsql security definer set search_path = '' as $$
declare existing uuid;
begin
  select id into existing from vault.secrets where name = 'kwp_api_key';
  if existing is null then
    perform vault.create_secret(p_secret, 'kwp_api_key', 'API key keywordplanner.vn (Keyword Research)');
  else
    perform vault.update_secret(existing, p_secret);
  end if;
end $$;

create function get_kwp_secret() returns text
language sql security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'kwp_api_key';
$$;

create function delete_kwp_secret() returns void
language sql security definer set search_path = '' as $$
  delete from vault.secrets where name = 'kwp_api_key';
$$;

revoke all on function set_kwp_secret(text), get_kwp_secret(), delete_kwp_secret() from public, anon, authenticated;
grant execute on function set_kwp_secret(text), get_kwp_secret(), delete_kwp_secret() to service_role;
