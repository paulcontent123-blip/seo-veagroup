# VEA SEO Dashboard — Đặc tả (Spec)

| | |
|---|---|
| Phiên bản spec | 0.1 (nháp, để duyệt) |
| Dựa trên | Bản demo `vea-seo-final.html` (v15.7) |
| Địa chỉ dự kiến | `seo.veagroup.global` |
| Trạng thái | Chờ duyệt phạm vi và các câu hỏi mở ở mục 11 |

---

## 1. Mục tiêu

Một dashboard nội bộ để theo dõi sức khỏe SEO của toàn bộ **27 website** thuộc VEA Group tại một nơi duy nhất. Dashboard trả lời nhanh 3 câu hỏi:

1. Site nào đang tăng hoặc giảm (clicks, impressions, vị trí trung bình, traffic)?
2. Site nào đang có vấn đề cần xử lý ngay (cảnh báo, site chậm hoặc chết)?
3. Nên làm gì tiếp theo (gợi ý hành động SEO, keyword mới, khoảng trống so với đối thủ)?

**Ngoài phạm vi:** Dashboard không sửa nội dung website, không đăng bài, không quản lý backlink. Đây là công cụ chỉ đọc dữ liệu.

## 2. Hiện trạng demo và khoảng cách với bản deploy

Demo là một file HTML chạy hoàn toàn trên trình duyệt. Mọi cấu hình (key, mapping) lưu trong `localStorage` của từng máy. Demo chứng minh được giao diện và luồng dữ liệu. Demo **chưa đủ điều kiện** để đưa lên một địa chỉ công khai.

| Hạng mục | Demo | Bản deploy (spec này) |
|---|---|---|
| Đăng nhập | Không có. User "Paul/Admin" gán cứng. | Bắt buộc, giới hạn theo tài khoản VEA (mục 6) |
| Lưu secret | Plaintext trong `localStorage` | Chỉ nằm ở server, trình duyệt không bao giờ thấy (mục 7) |
| Cấu hình dùng chung | Mỗi máy nhập riêng | Lưu tập trung, mọi người dùng cùng một cấu hình |
| Gọi Google/DataForSEO/KWP | Trực tiếp từ trình duyệt | Qua backend của VEA |
| Dữ liệu | Có số giả (mock) khi chưa kết nối | Không hiển thị số giả. Thiếu dữ liệu thì báo "chưa có dữ liệu". |
| Kiểm tra uptime | `no-cors`, không đọc được status code | Backend gọi trực tiếp, đọc status code và thời gian phản hồi |

## 3. Người dùng và quyền

| Vai trò | Quyền |
|---|---|
| **Viewer** | Xem mọi trang, xuất CSV/JSON. |
| **Admin** | Như Viewer, cộng với: nhập hoặc đổi key kết nối, sửa danh sách domain và mapping GA4, bật/tắt trạng thái deployed. |

Số người dùng dự kiến: _(chờ trả lời ở mục 11, câu 1)_.

## 4. Nguồn dữ liệu

| Nguồn | Dùng cho | Xác thực |
|---|---|---|
| **Google Search Console** | Clicks, impressions, CTR, vị trí, top keywords, từng domain | Service account |
| **Google Analytics 4** | Sessions, người dùng, thời gian tương tác, theo property | Service account (một tài khoản dùng chung nhiều property) |
| **DataForSEO** | Traffic ước tính của đối thủ (SimilarWeb), SERP | Login và password của DataForSEO |
| **Keyword Planner proxy (KWP)** | Volume, CPC, độ khó, ý tưởng từ khóa từ domain đối thủ | API key, tính credit |
| **Ping uptime** | Site có sống không, thời gian phản hồi | Không cần |

Mỗi nguồn có thể lỗi hoặc hết hạn mức độc lập. Giao diện phải hiển thị trạng thái từng nguồn (đã kết nối, lỗi, hết credit) và các trang còn lại vẫn dùng được khi một nguồn chết.

## 5. Chức năng

### 5.1 Overview
- Thẻ KPI tổng hợp toàn hệ thống trong khoảng ngày đã chọn: clicks, impressions, CTR, vị trí trung bình, sessions.
- Biểu đồ cột theo tháng (6 tháng gần nhất): traffic và GSC clicks.
- Bảng "Top domains theo traffic".
- Khối "Cảnh báo gần đây" (3 cảnh báo mới nhất), có liên kết sang trang Alerts.
- Chọn khoảng ngày: nhập từ ngày/đến ngày, hoặc nút nhanh 28 ngày, 3 tháng, 6 tháng (mặc định 28 ngày).

### 5.2 Danh sách domain
- Trang "Tất cả (27)" có ô tìm kiếm theo tên domain và bộ lọc theo nhóm.
- 6 trang nhóm, mỗi trang là bảng domain của nhóm đó:

| Nhóm | Số domain |
|---|---|
| Thuế / Pháp lý | 9 |
| Booking / KOL / KOC | 6 |
| Lifestyle / Giải trí | 4 |
| Sức khỏe / Y tế | 3 |
| Việc làm / Học tập | 2 |
| Bảo hiểm / Tài chính | 3 |

- Mỗi dòng gồm: tên thân thiện, domain, nhóm, clicks, impressions, CTR, vị trí, sessions, trạng thái (Deployed hoặc Chưa deploy). Bấm vào dòng sẽ mở trang chi tiết.
- Số lượng domain và tên nhóm lấy từ cấu hình, không viết cứng trong giao diện.

### 5.3 Chi tiết domain
- Đầu trang: tên, domain, nhóm, trạng thái.
- Chọn khoảng ngày như Overview.
- Các chỉ số GSC. Nếu domain có property GA4 thì thêm các chỉ số GA4.
- Hai biểu đồ: clicks theo tháng, impressions theo tháng.
- **Báo cáo tự động:** đoạn nhận xét tóm tắt tình hình domain, sinh theo quy tắc từ số liệu. Không dùng AI sinh nội dung ở bản đầu.
- Bảng **Top Keywords (GSC)**: từ khóa, clicks, impressions, CTR, vị trí.
- Nút quay lại trở về đúng trang đã mở nó (danh sách, nhóm hoặc GA4).

### 5.4 Alerts (cảnh báo)
Hệ thống tự sinh cảnh báo khi đồng bộ dữ liệu. Các quy tắc lấy từ demo, ngưỡng cần chốt (mục 11, câu 5):

| Loại | Điều kiện trong demo | Mức |
|---|---|---|
| `click_drop` | Clicks giảm hơn 20% so với kỳ trước | Critical nếu giảm hơn 30%, ngược lại High |
| `position_drop` | Vị trí trung bình xấu đi hơn 1,5 bậc | _(theo demo)_ |
| `uptime` | Thời gian phản hồi trung bình trên 500 ms | High nếu trên 1000 ms, ngược lại Medium |
| `index_drop` | Số trang được index giảm (demo chỉ có ở dữ liệu mẫu) | Medium |

- Trang Alerts có bộ lọc theo mức: Tất cả, Critical, High, Medium.
- Huy hiệu trên sidebar hiển thị số cảnh báo Critical.
- Mỗi cảnh báo có: domain, loại, nội dung, mức, thời điểm.
- `index_drop` hiện chưa có nguồn dữ liệu thật trong demo. Cần xác nhận có làm ở bản đầu hay không.

### 5.5 Keywords và SEO Actions
- **SEO Action Recommendations:** danh sách việc cần làm, sinh theo quy tắc từ dữ liệu GSC của từng domain, có bộ lọc theo domain và nút làm mới. Quy tắc trong demo:

| Điều kiện | Ưu tiên | Gợi ý |
|---|---|---|
| Impressions trên 1000 và CTR dưới 2% | High | Tối ưu title và description |
| Vị trí từ 11 đến 20 | Medium | Đẩy lên trang 1 |
| CTR dưới 1,5% | Medium | Viết lại title |
| Vị trí trên 20 | High | Cải thiện nội dung và backlink |
| Impressions trên 500 nhưng clicks dưới 10 | High | Kiểm tra snippet |

- **Uptime:** lưới 27 domain, mỗi ô hiển thị sống/chết và thời gian phản hồi. Kết quả được cache 5 phút.
- **Chi tiết keyword theo domain** trong trang này.
- **Keyword research (KWP):** nhập từ khóa gốc, trả về ý tưởng kèm volume, CPC, độ khó. Có chế độ gom nhóm và nút sao chép CSV.

### 5.6 GA4 Analytics
- Chọn kỳ so sánh: 7, 28 hoặc 90 ngày, có nút làm mới.
- Hiển thị số liệu theo từng property GA4, kèm mức tăng giảm so với kỳ trước (`ga4Delta`).
- **Mapping property ↔ domain:** một property có thể gắn nhiều domain. Hỗ trợ thêm hoặc xóa từng mapping, tự dò property từ tài khoản (`autoDetectGA4Props`), nhập và xuất mapping hàng loạt bằng JSON.

### 5.7 Competitor Research
- Chọn một domain của VEA và nhập tối đa 3 đối thủ.
- So sánh dựa trên dữ liệu GSC của domain mình và traffic ước tính của đối thủ (DataForSEO). Phát hiện **keyword gap** (từ khóa đối thủ có mà mình xếp thấp hoặc không có).
- **Keyword Ideas từ domain đối thủ (KWP):** nhập domain và chọn lấy 50, 100 hoặc 200 từ khóa, kèm volume, CPC, độ khó, và sao chép CSV.
- Mọi lần gọi API tốn phí phải có xác nhận hoặc hiển thị số credit còn lại (mục 8).

### 5.8 Settings
- **Kết nối:** nhập, kiểm tra và xóa kết nối cho GSC, GA4, DataForSEO, KWP. Chỉ Admin thấy. Sau khi lưu, giao diện **không bao giờ hiển thị lại** giá trị secret, chỉ hiện trạng thái và nút "Thay mới" hoặc "Xóa".
- **Quản lý domain:** thêm domain mới, bật hoặc tắt trạng thái deployed thủ công.
- **Xuất dữ liệu:** CSV và JSON cho toàn bộ Overview, hoặc cho một domain và một kỳ.

### 5.9 Chung
- Chế độ sáng và tối, mặc định theo hệ thống, người dùng đổi được.
- Responsive: dùng được trên điện thoại (sidebar thu gọn).
- Nút **Sync** trên thanh trên cùng để chủ động đồng bộ.
- Giao diện tiếng Việt.

## 6. Xác thực và phân quyền

- Toàn bộ site (kể cả tài nguyên tĩnh) nằm sau đăng nhập. Người chưa đăng nhập không thấy được cả danh sách domain.
- **Đã chốt (2026-12-04):** đăng nhập **email + mật khẩu** bằng Supabase Auth. **Không ai tự đăng ký được**: tài khoản chỉ do Admin tạo (Admin đặt mật khẩu ban đầu, người dùng bị buộc đổi ở lần đăng nhập đầu). Quên mật khẩu thì Admin đặt lại. Đăng nhập Google để dành, làm sau nếu có yêu cầu. Chi tiết: thay đổi 002 (thư mục `docs/` chỉ để local).
- Backend kiểm tra vai trò ở **mọi** endpoint ghi hoặc đụng đến secret. Không chỉ ẩn nút trên giao diện.
- Thêm `noindex` (thẻ meta và header) để công cụ tìm kiếm không index trang.

## 7. Kiến trúc đề xuất

```
Trình duyệt ──► seo.veagroup.global (Cloudflare Pages: giao diện tĩnh, sau Access)
                      │
                      ▼
              Backend API (Cloudflare Worker của VEA)
              ├─ giữ secret: service account GSC/GA4, DataForSEO, KWP
              ├─ ký JWT, gọi Google/DataForSEO/KWP
              ├─ cache kết quả (KV hoặc D1) và lưu cấu hình dùng chung
              └─ job định kỳ: đồng bộ GSC/GA4, ping uptime, sinh cảnh báo
```

Nguyên tắc:
1. **Trình duyệt không chứa secret.** Giao diện chỉ gọi API nội bộ của VEA.
2. **Cấu hình lưu tập trung:** danh sách domain, nhóm, mapping GA4, cờ deployed, ngưỡng cảnh báo. Giao diện đọc từ API, không còn danh sách cứng.
3. **Đồng bộ chạy nền theo lịch** (ví dụ mỗi 6 giờ), kết quả lưu lại để mở trang là có số ngay, không phải chờ gọi API Google.
4. **Lưu lịch sử** snapshot hằng ngày để có biểu đồ và so sánh kỳ trước mà không phụ thuộc giới hạn của API.
5. Giao diện có thể giữ nguyên là web tĩnh. Tách JS và CSS ra khỏi file HTML để dễ bảo trì và áp CSP chặt.

Lựa chọn Cloudflare dựa trên việc đã dùng Worker. Có thể đổi nếu VEA host ở nơi khác (mục 11, câu 3).

## 8. Yêu cầu phi chức năng

**Bảo mật**
- Secret chỉ lưu ở biến môi trường hoặc secret store của backend. Không ghi log secret.
- CSP chặt, `connect-src` chỉ gồm domain backend. Thêm `X-Frame-Options`, `Referrer-Policy`, `X-Content-Type-Options`.
- Mọi dữ liệu từ bên ngoài (query GSC, domain đối thủ, phản hồi API) **phải được escape** trước khi chèn vào giao diện. Demo hiện có khoảng 150 chỗ gán `innerHTML`, cần xử lý lại.
- Service account chỉ cấp quyền đọc (`webmasters.readonly`, `analytics.readonly`).

**Hiệu năng**
- Mở Overview dưới 2 giây khi đã có dữ liệu đồng bộ sẵn.
- Không gọi API ngoài trực tiếp khi người dùng mở trang. Chỉ đọc dữ liệu đã đồng bộ.

**Chi phí và giới hạn**
- KWP tính credit và giới hạn 15 lần gọi mỗi phút. Backend phải kiểm soát tốc độ và hiển thị số dư.
- Có giới hạn hằng ngày cho các lần gọi tốn phí (DataForSEO, KWP) để tránh cháy ngân sách do bấm nhầm.

**Độ tin cậy**
- Một nguồn dữ liệu lỗi không làm hỏng các trang khác.
- Dữ liệu cũ phải ghi rõ thời điểm đồng bộ gần nhất.

**Dữ liệu trung thực**
- Không hiển thị số mô phỏng như số thật. Bản demo có dữ liệu mẫu, nên có thể giữ làm chế độ `?demo=1` chỉ cho môi trường thử, kèm banner rõ ràng. Bản chính thức tắt hẳn.

## 9. Mốc triển khai đề xuất

| Giai đoạn | Nội dung | Kết quả |
|---|---|---|
| **0. Chặn truy cập** | Đưa bản demo lên `seo.veagroup.global` sau Cloudflare Access, thêm `noindex` và các header bảo mật, **không nhập key thật vào bản này** | Có địa chỉ để xem giao diện, chưa có dữ liệu thật |
| **1. Backend và secret** | Dựng Worker giữ secret, endpoint đồng bộ GSC/GA4, lưu cấu hình dùng chung | Overview, danh sách và chi tiết domain chạy bằng dữ liệu thật cho mọi người |
| **2. Cảnh báo và uptime** | Job định kỳ, sinh alerts, ping phía server, lưu lịch sử | Trang Alerts, Uptime và SEO Actions hoạt động |
| **3. Competitor và KWP** | Chuyển DataForSEO và KWP sang backend, thêm kiểm soát credit | Trang Competitor và Keyword research hoạt động |
| **4. Dọn dẹp** | Escape dữ liệu ngoài, tách file, đưa danh sách domain ra cấu hình, kiểm thử | Bản ổn định |

Giai đoạn 0 có thể xong trong nửa ngày. Các giai đoạn sau chưa ước lượng vì phụ thuộc câu trả lời ở mục 11.

## 10. Tiêu chí nghiệm thu

1. Người chưa đăng nhập, hoặc có tài khoản đã bị vô hiệu hóa, không xem được bất kỳ nội dung nào của site. Không ai tự tạo được tài khoản.
2. Mở DevTools (tab Application, Network, Sources) không tìm thấy private key, mật khẩu hay API key ở bất kỳ đâu.
3. Hai người dùng ở hai máy khác nhau thấy cùng một cấu hình và cùng số liệu.
4. 27 domain hiển thị đúng nhóm, tên và số liệu GSC khớp với giao diện Search Console (sai lệch dưới 1% do chênh thời điểm).
5. Một domain trả lỗi 500 hoặc timeout được báo là "chết" trong Uptime (demo hiện không làm được việc này).
6. Khi ngắt một nguồn (ví dụ KWP hết credit), các trang khác vẫn dùng bình thường và nguồn lỗi hiển thị rõ nguyên nhân.
7. Không có dữ liệu giả xuất hiện ở bản chính thức.
8. Dữ liệu đối thủ chứa ký tự HTML (ví dụ `<img onerror=...>`) hiển thị thành chữ thường, không chạy mã.

## 11. Câu hỏi mở (cần người yêu cầu trả lời)

1. **Ai dùng?** Chỉ vài người nội bộ hay cả team, bao nhiêu người, ai là Admin?
2. ~~Đăng nhập kiểu nào?~~ **Đã chốt:** email + mật khẩu qua Supabase Auth, Admin tạo tài khoản.
3. **Host ở đâu?** `veagroup.global` đang dùng Cloudflare hay nơi khác? Ai quản lý DNS để tạo bản ghi `seo`?
4. **Worker KWP:** `kwp-proxy.xuongphimngontinh.workers.dev` thuộc ai? Được phép dùng lâu dài cho VEA không, hay VEA dựng proxy riêng?
5. **Ngưỡng cảnh báo:** các ngưỡng trong mục 5.4 (20%, 30%, 1,5 bậc, 500 ms) có đúng ý, ai nhận cảnh báo, và có cần gửi qua email, Slack hay Telegram thay vì chỉ xem trên web?
6. **`index_drop`:** có làm ở bản đầu không? (Cần thêm nguồn dữ liệu index từ GSC.)
7. **Tài khoản kết nối:** GSC, GA4, DataForSEO, KWP đang dùng tài khoản của VEA hay cá nhân? Ai sở hữu và trả phí?
8. **Lịch sử dữ liệu:** cần giữ bao lâu (6 tháng, 12 tháng, lâu hơn)?
9. **Danh sách 27 domain** đã đầy đủ chưa, và có thêm domain thường xuyên không?
10. **Báo cáo tự động ở trang chi tiết:** giữ dạng quy tắc cố định, hay muốn dùng AI sinh nhận xét (tốn thêm chi phí và cần thêm một nguồn dữ liệu ra ngoài)?
