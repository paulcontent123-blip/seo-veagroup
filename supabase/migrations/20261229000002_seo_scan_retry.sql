-- Thay đổi 029: gọi lịch quét SEO thêm lần thứ hai lúc 02:30, phòng lần 02:00 đứt mạng giữa pg_net và Vercel
-- (đã gặp "Error in the HTTP2 framing layer" khi gọi thử ngày 29/12). Gọi hai lần không quét trùng: web vừa quét xong thì chưa đến hạn.
-- cron.schedule cùng tên là sửa lịch đang có, chạy lại nhiều lần cũng được. 19:00 và 19:30 UTC = 02:00 và 02:30 giờ Việt Nam.
select cron.schedule('vea-seo-scan', '0,30 19 * * *', $$select public.call_app_cron('/api/cron/seo-scan')$$);
