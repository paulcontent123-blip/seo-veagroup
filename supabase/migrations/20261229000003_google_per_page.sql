-- Thay đổi 032 bước 2: số liệu Search Console theo từng trang, để biết từ khóa của mỗi trang,
-- trang nào tranh từ khóa, trang nào Google đã index và đã đọc lại chưa.
-- Thứ tự: deploy code trước, áp file này sau. Chỉ thêm hai bảng mới, không đổi bảng hay dữ liệu cũ,
-- nên áp trước cũng không ảnh hưởng code đang chạy. Chạy lại không hỏng.
-- Không tạo lịch mới: việc hỏi index chạy trong lịch đồng bộ đã có.
-- Lui: drop table gsc_page_queries; drop table seo_index_status;

-- Từ khóa theo trang, gộp 28 ngày gần nhất (không lưu theo ngày). Mỗi lần đồng bộ thay toàn bộ dòng của một web.
create table if not exists gsc_page_queries (
  domain_id   uuid not null references domains(id) on delete cascade,
  page        text not null,                                   -- URL đầy đủ
  query       text not null,
  clicks      int  not null,
  impressions int  not null,
  ctr         numeric(8,6) not null,
  position    numeric(6,2) not null,
  source      data_source not null,
  synced_at   timestamptz not null default now(),             -- lúc lấy số; lỗi chỉ được coi là đã sửa khi có số mới hơn lần thấy lỗi
  primary key (domain_id, page, query),
  constraint gsc_page_queries_values_chk check (
    clicks >= 0 and impressions >= 0 and clicks <= impressions
    and ctr >= 0 and ctr <= 1 and position >= 0)
);

-- Trạng thái index Google trả về cho từng địa chỉ đã quét. `site` và `url` cùng nghĩa với seo_pages.
-- Không khóa ngoại tới seo_pages: quét lại có thể xóa trang, lần hỏi Google trước vẫn cần giữ.
create table if not exists seo_index_status (
  site             text not null,
  url              text not null,
  verdict          text,
  coverage_state   text,
  google_canonical text,
  user_canonical   text,
  last_crawl_time  timestamptz,                                -- null: Google chưa đọc trang
  checked_at       timestamptz not null,                       -- lần hỏi Google gần nhất
  primary key (site, url)
);

alter table gsc_page_queries enable row level security;
alter table seo_index_status enable row level security;

-- Thành viên đọc. Không có policy và quyền ghi cho người đăng nhập: chỉ service role ghi.
revoke all on gsc_page_queries, seo_index_status from anon, authenticated;
grant select on gsc_page_queries, seo_index_status to authenticated;
grant all    on gsc_page_queries, seo_index_status to service_role;

drop policy if exists gsc_page_queries_read on gsc_page_queries;
create policy gsc_page_queries_read on gsc_page_queries for select to authenticated using (is_member());
drop policy if exists seo_index_status_read on seo_index_status;
create policy seo_index_status_read on seo_index_status for select to authenticated using (is_member());
