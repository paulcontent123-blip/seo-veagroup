-- Sinh tự động bởi scripts/gen-seed-sql.ts. KHÔNG sửa tay.

insert into domain_groups (name, slug, sort_order) values
  ('Thuế / Pháp lý', 'thue', 0),
  ('Booking / KOL / KOC', 'booking', 1),
  ('Lifestyle / Giải trí', 'lifestyle', 2),
  ('Sức khỏe / Y tế', 'suckhoe', 3),
  ('Việc làm / Học tập', 'vieclam', 4),
  ('Bảo hiểm / Tài chính', 'taichinh', 5)
on conflict (slug) do nothing;

insert into domains (hostname, display_name, group_id, gsc_site_url)
select v.hostname, v.display_name, g.id, v.gsc_site_url from (values
  ('nothue.com', 'Nộp Thuế Online', 'thue', 'sc-domain:nothue.com'),
  ('tracuunothue.com', 'Tra Cứu Nộp Thuế', 'thue', 'sc-domain:tracuunothue.com'),
  ('danhbaluatsu.asia', 'Danh Bạ Luật Sư', 'thue', 'sc-domain:danhbaluatsu.asia'),
  ('tranhchap.com.vn', 'Tranh Chấp Pháp Lý', 'thue', 'sc-domain:tranhchap.com.vn'),
  ('dangkygiayphep.vn', 'Đăng Ký Giấy Phép (.vn)', 'thue', 'sc-domain:dangkygiayphep.vn'),
  ('dangkygiayphep.com.vn', 'Đăng Ký Giấy Phép (.com.vn)', 'thue', 'sc-domain:dangkygiayphep.com.vn'),
  ('dangkydoanhnghiep.net', 'Đăng Ký Doanh Nghiệp', 'thue', 'sc-domain:dangkydoanhnghiep.net'),
  ('dichvuthue.net', 'Dịch Vụ Thuế', 'thue', 'sc-domain:dichvuthue.net'),
  ('chungchi.net', 'Chứng Chỉ', 'thue', 'sc-domain:chungchi.net'),
  ('bookingkols.com.vn', 'Booking KOLs', 'booking', 'sc-domain:bookingkols.com.vn'),
  ('bookingkoc.com.vn', 'Booking KOC (.com.vn)', 'booking', 'sc-domain:bookingkoc.com.vn'),
  ('bookingkoc.vn', 'Booking KOC (.vn)', 'booking', 'sc-domain:bookingkoc.vn'),
  ('bookingkol.net', 'Booking KOL', 'booking', 'sc-domain:bookingkol.net'),
  ('bookingugc.com', 'Booking UGC', 'booking', 'sc-domain:bookingugc.com'),
  ('bookingmodel.com', 'Booking Model', 'booking', 'sc-domain:bookingmodel.com'),
  ('nightlife.com.vn', 'Nightlife VN', 'lifestyle', 'sc-domain:nightlife.com.vn'),
  ('truyenma.com.vn', 'Truyện Ma VN', 'lifestyle', 'sc-domain:truyenma.com.vn'),
  ('xemtarot.com.vn', 'Xem Tarot', 'lifestyle', 'sc-domain:xemtarot.com.vn'),
  ('phunxam.com.vn', 'Phun Xăm', 'lifestyle', 'sc-domain:phunxam.com.vn'),
  ('suaembe.com', 'Sữa Em Bé', 'suckhoe', 'sc-domain:suaembe.com'),
  ('suacongthuc.com', 'Sữa Công Thức', 'suckhoe', 'sc-domain:suacongthuc.com'),
  ('danhbabacsi.com.vn', 'Danh Bạ Bác Sĩ', 'suckhoe', 'sc-domain:danhbabacsi.com.vn'),
  ('vieclamcongnhan.com', 'Việc Làm Công Nhân', 'vieclam', 'sc-domain:vieclamcongnhan.com'),
  ('hoctoeic.com.vn', 'Học TOEIC', 'vieclam', 'sc-domain:hoctoeic.com.vn'),
  ('muabaohiem.net', 'Mua Bảo Hiểm', 'taichinh', 'sc-domain:muabaohiem.net'),
  ('thiennguyen.com.vn', 'Thiên Nguyên', 'taichinh', 'sc-domain:thiennguyen.com.vn'),
  ('trangsucvang.vn', 'Trang Sức Vàng', 'taichinh', 'sc-domain:trangsucvang.vn')
) as v(hostname, display_name, group_slug, gsc_site_url)
join domain_groups g on g.slug = v.group_slug
on conflict (hostname) do nothing;

insert into alert_rules (type, params) values
  ('click_drop', '{"window_days":7,"high_pct":20,"critical_pct":30}'::jsonb),
  ('position_drop', '{"window_days":7,"min_diff":1.5}'::jsonb),
  ('slow_response', '{"threshold_ms":500,"high_ms":1000,"min_checks":3}'::jsonb),
  ('site_down', '{"consecutive":3}'::jsonb)
on conflict (type) do nothing;

insert into app_settings (key, value) values ('sync_interval_hours', '6'::jsonb), ('gsc_queries_per_day', '60'::jsonb)
on conflict (key) do nothing;
insert into integrations (provider) values ('gsc'), ('ga4'), ('dataforseo'), ('kwp') on conflict (provider) do nothing;
