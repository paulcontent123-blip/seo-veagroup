-- Thay đổi 035: số đo tốc độ tải trang (Google PageSpeed, di động) và lịch đo hằng đêm.
-- Cần bảng riêng vì luật tốc độ so hai lần đo cách nhau, và màn hình cần lần đo trước để thấy xu hướng.
-- CHỈ chạy file này SAU KHI đã deploy bản có /api/cron/speed (lịch bên dưới gọi route đó).
-- Lịch dùng lại địa chỉ web và secret đã có trong Vault (thay đổi 008). Khóa PageSpeed không nằm trong database.
-- Chỉ thêm một bảng và một lịch, không đổi bảng hay dữ liệu cũ. Chạy lại không hỏng.
-- Tắt đo: select cron.unschedule('vea-speed');
-- Lui: tắt lịch như trên. Bảng để lại không ảnh hưởng gì; muốn bỏ hẳn (mất toàn bộ số đo): drop table seo_speed;

-- Mỗi dòng là một lần đo một trang. Job đo chỉ giữ 12 lần gần nhất mỗi trang (database không tự xóa).
-- `site` và `url` cùng nghĩa với seo_pages. Không khóa ngoại: quét lại có thể xóa trang, lịch sử đo vẫn cần giữ.
create table if not exists seo_speed (
  site        text not null,
  url         text not null,
  tested_at   timestamptz not null,
  performance int,                                    -- các cột số để null khi lần đo lỗi
  lcp_ms      int,
  cls         numeric(6,3),
  images      jsonb default '[]'::jsonb,              -- ảnh nặng; null: không đọc được danh sách ảnh
  tips        jsonb not null default '[]'::jsonb,     -- việc nên làm do Google gợi ý
  field       jsonb,                                  -- số người dùng thật, null nếu Google không có
  error       text,                                   -- có chữ khi lần đo lỗi
  primary key (site, url, tested_at)
);

alter table seo_speed enable row level security;

-- Thành viên đọc. Không có policy và quyền ghi cho người đăng nhập (kể cả Admin): chỉ service role ghi.
revoke all on seo_speed from anon, authenticated;
grant select on seo_speed to authenticated;
grant all    on seo_speed to service_role;

drop policy if exists seo_speed_read on seo_speed;
create policy seo_speed_read on seo_speed for select to authenticated using (is_member());

-- Đo chạy sau lượt quét SEO, ba lượt mỗi đêm; lượt sau làm tiếp phần lượt trước chưa kịp.
-- Giờ của pg_cron là UTC: 20:00, 20:15, 20:30 UTC = 03:00, 03:15, 03:30 giờ Việt Nam.
-- cron.schedule cùng tên là sửa lịch đang có, chạy lại nhiều lần cũng được.
select cron.schedule('vea-speed', '0,15,30 20 * * *', $$select public.call_app_cron('/api/cron/speed')$$);
