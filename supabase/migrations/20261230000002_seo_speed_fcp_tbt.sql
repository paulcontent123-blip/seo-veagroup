-- Thay đổi 035, mục 4.6: thêm FCP và TBT vào số đo tốc độ, chỉ để xem (không sinh lỗi mới).
-- Cần cột mới vì hai số này chưa được lưu. Điểm hiệu năng đã có sẵn ở cột performance.
-- ÁP FILE NÀY TRƯỚC KHI CHẠY CODE ĐỌC HAI CỘT fcp_ms, tbt_ms (cả ở máy lẫn khi deploy): thiếu cột thì việc đọc
-- số tốc độ hỏng và khối tốc độ trống. Code cũ không đọc hai cột này nên áp trước không ảnh hưởng gì.
-- Chạy sau 20261230000001_seo_speed.sql. Chỉ thêm hai cột cho phép null, không đổi dữ liệu cũ. Chạy lại không hỏng.
-- Lần đo cũ để null (giao diện ghi "chưa có dữ liệu"). RLS và quyền đặt cho cả bảng nên cột mới dùng theo, không cấp thêm.
-- Lui: để lại hai cột cũng không ảnh hưởng gì.

alter table seo_speed
  add column if not exists fcp_ms int,   -- mili giây tới khi thấy chữ hoặc hình đầu tiên
  add column if not exists tbt_ms int;   -- mili giây trang bị đơ khi đang tải
