-- Gộp số đo uptime ngay trong database: đo 5 phút một lần sinh khoảng 7.800 dòng mỗi ngày,
-- kéo dòng thô về mỗi lần mở trang hoặc chạy job là quá nặng. Chạy bằng quyền người gọi nên RLS vẫn áp dụng.

-- Trang Keywords & Uptime: mỗi domain mỗi giờ một dòng.
create function uptime_hourly(p_hours int default 24)
returns table (domain_id uuid, hours_ago int, checks int, failed int, avg_ms int)
language sql stable set search_path = public as $$
  select c.domain_id,
         floor(extract(epoch from (now() - c.checked_at)) / 3600)::int,
         count(*)::int,
         (count(*) filter (where not c.ok))::int,
         round(avg(c.response_ms) filter (where c.ok))::int
  from uptime_checks c
  where c.checked_at > now() - make_interval(hours => p_hours)
  group by 1, 2
  order by 1, 2
$$;

-- Luật cảnh báo: số tổng của cả khoảng và `p_tail` lần đo cuối (cũ trước mới sau).
create function uptime_alert_stats(p_since timestamptz, p_tail int)
returns table (domain_id uuid, ok_count int, ok_avg_ms double precision, has_ok boolean, tail jsonb)
language sql stable set search_path = public as $$
  select d.id, s.ok_count, s.ok_avg_ms, s.has_ok, t.tail
  from domains d
  cross join lateral (
    select (count(*) filter (where u.ok and u.response_ms is not null))::int as ok_count,
           (avg(u.response_ms) filter (where u.ok and u.response_ms is not null))::double precision as ok_avg_ms,
           coalesce(bool_or(u.ok), false) as has_ok,
           count(*) as total
    from uptime_checks u where u.domain_id = d.id and u.checked_at >= p_since
  ) s
  cross join lateral (
    select jsonb_agg(jsonb_build_object('checked_at', x.checked_at, 'status_code', x.status_code, 'ok', x.ok, 'response_ms', x.response_ms)
                     order by x.checked_at) as tail
    from (select checked_at, status_code, ok, response_ms from uptime_checks
          where domain_id = d.id and checked_at >= p_since order by checked_at desc limit p_tail) x
  ) t
  where d.status = 'active' and s.total > 0
  order by d.id
$$;

revoke all on function uptime_hourly(int), uptime_alert_stats(timestamptz, int) from public, anon;
grant execute on function uptime_hourly(int) to authenticated, service_role;
grant execute on function uptime_alert_stats(timestamptz, int) to service_role;
