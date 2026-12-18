-- sourceKind() hỏi "còn dòng mô phỏng nào không" ở mỗi lần chuyển trang. Khi dữ liệu đã là số thật thì không có dòng
-- nào khớp, nên không có index là phải đọc hết bảng. Index một phần này gần như rỗng nên rất nhẹ.
create index if not exists gsc_daily_mock_idx on gsc_daily (source) where source = 'mock';
