-- Lưu khóa service account Google trong Supabase Vault (mã hóa). Chỉ service_role gọi được.

create function set_google_secret(p_secret text) returns void
language plpgsql security definer set search_path = '' as $$
declare existing uuid;
begin
  select id into existing from vault.secrets where name = 'google_service_account';
  if existing is null then
    perform vault.create_secret(p_secret, 'google_service_account', 'Khóa service account cho GSC/GA4');
  else
    perform vault.update_secret(existing, p_secret);
  end if;
end $$;

create function get_google_secret() returns text
language sql security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'google_service_account';
$$;

create function delete_google_secret() returns void
language sql security definer set search_path = '' as $$
  delete from vault.secrets where name = 'google_service_account';
$$;

revoke all on function set_google_secret(text), get_google_secret(), delete_google_secret() from public, anon, authenticated;
grant execute on function set_google_secret(text), get_google_secret(), delete_google_secret() to service_role;
