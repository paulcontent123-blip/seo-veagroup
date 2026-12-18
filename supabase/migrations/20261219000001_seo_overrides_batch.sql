-- Sửa hàng loạt (thay đổi 017): các sửa đổi cùng một đợt có chung batch_id để hoàn tác cả đợt.
-- Chỉ thêm cột cho phép trống, không đổi dữ liệu cũ; sửa đổi lẻ như trước thì batch_id để trống.
alter table public.seo_overrides add column if not exists batch_id uuid;
create index if not exists seo_overrides_batch_idx on public.seo_overrides (batch_id) where batch_id is not null;
