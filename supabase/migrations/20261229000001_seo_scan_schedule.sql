-- Thay đổi 029: lịch quét SEO. Mỗi đêm gọi một lần; route tự chọn web đến hạn theo chu kỳ (3 hoặc 7 ngày) đặt trong Settings.
-- CHỈ chạy file này SAU KHI đã deploy bản có /api/cron/seo-scan. Dùng lại địa chỉ web và secret đã có trong Vault (thay đổi 008).
-- Tắt hẳn: select cron.unschedule('vea-seo-scan');   (tạm dừng thì dùng Settings)
-- Giờ của pg_cron là UTC: 19:00 UTC = 02:00 giờ Việt Nam.
select cron.schedule('vea-seo-scan', '0 19 * * *', $$select public.call_app_cron('/api/cron/seo-scan')$$);
