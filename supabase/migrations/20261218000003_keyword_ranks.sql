-- Trang Keywords: cộng sẵn hai kỳ 7 ngày theo (domain, từ khóa) ngay trong database, mỗi cặp một dòng.
-- Trước đây trang kéo mọi dòng thô (ngày × từ khóa) của từng domain về rồi tự cộng, mất hàng chục lượt gọi.
-- Chạy bằng quyền người gọi nên RLS vẫn áp dụng. Công thức xếp hạng (ngưỡng, delta, top N) vẫn nằm ở mã TypeScript.
create or replace function keyword_ranks(p_end date, p_domain uuid default null)
returns table (
  domain_id uuid, query text,
  cur_clicks bigint, cur_impressions bigint, cur_pos_weighted double precision,
  prev_impressions bigint, prev_pos_weighted double precision,
  mock_only boolean
)
language sql stable set search_path = public as $$
  select q.domain_id, q.query,
         coalesce(sum(q.clicks) filter (where q.date > p_end - 7), 0)::bigint,
         coalesce(sum(q.impressions) filter (where q.date > p_end - 7), 0)::bigint,
         coalesce(sum(q.position * q.impressions) filter (where q.date > p_end - 7), 0)::double precision,
         coalesce(sum(q.impressions) filter (where q.date <= p_end - 7), 0)::bigint,
         coalesce(sum(q.position * q.impressions) filter (where q.date <= p_end - 7), 0)::double precision,
         bool_and(q.source = 'mock')
  from gsc_queries q
  join domains d on d.id = q.domain_id and d.status = 'active'
  where q.date between p_end - 13 and p_end
    and (p_domain is null or q.domain_id = p_domain)
  group by q.domain_id, q.query
  having coalesce(sum(q.impressions) filter (where q.date > p_end - 7), 0) >= 10
     and (p_domain is not null or coalesce(sum(q.impressions) filter (where q.date <= p_end - 7), 0) >= 10)
  order by q.domain_id, q.query
$$;

revoke all on function keyword_ranks(date, uuid) from public, anon;
grant execute on function keyword_ranks(date, uuid) to authenticated, service_role;
