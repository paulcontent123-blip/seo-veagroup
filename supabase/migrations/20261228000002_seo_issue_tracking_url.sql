-- Thay đổi 027 (sửa): khóa theo dõi dùng URL đầy đủ thay vì đường dẫn, vì có lỗi cùng loại, cùng đường dẫn nhưng khác URL
-- (ví dụ http://domain/ và http://www.domain/ cùng là lỗi "http chưa chuyển sang https" ở "/"). Bản cũ gộp hai lỗi làm một.
-- Bảng mới tạo cùng ngày và chỉ chứa mốc đầu từ lần quét thử, nên xóa để quét lại cho đúng khóa mới.
delete from seo_issue_tracking;
alter table seo_issue_tracking add column url text not null;
alter table seo_issue_tracking drop constraint seo_issue_tracking_pkey;
alter table seo_issue_tracking add primary key (site, code, url);
