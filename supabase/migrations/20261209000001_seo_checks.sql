-- Spec 007: dữ kiện thô của lượt quét (robots.txt, SSL, chuyển hướng...). Lỗi vẫn tính lúc đọc.
alter table seo_scans add column checks jsonb not null default '{}'::jsonb;
