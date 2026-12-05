# VEA SEO Dashboard — Lộ trình phát triển

| | |
|---|---|
| Phiên bản | 0.1 (nháp, để duyệt) |
| Dựa trên | [SPEC.md](SPEC.md) v0.1 và bản demo `vea-seo-final.html` |
| Stack | Next.js 15 (App Router) + Supabase, dữ liệu GSC/GA4 chạy bằng **mock trước, live sau** |
| Địa chỉ | `seo.veagroup.global` |

---

## 0. Điều chỉnh so với SPEC

SPEC.md đề xuất Cloudflare Pages + Worker. Lộ trình này dùng Next 15 + Supabase theo yêu cầu mới, nên có 4 thay đổi. SPEC cần cập nhật lại mục 6, 7 và 9 cho khớp.

| Hạng mục | SPEC v0.1 | Lộ trình này |
|---|---|---|
| Giao diện + backend | Trang tĩnh + Cloudflare Worker | Next.js 15: Server Components + Route Handlers |
| Đăng nhập | Cloudflare Access | Supabase Auth (email + mật khẩu, tài khoản do Admin tạo, không có đăng ký công khai) |
| Lưu dữ liệu và cấu hình | KV hoặc D1 | Supabase Postgres + RLS |
| Dữ liệu giả | Chỉ `?demo=1` ở môi trường thử | **Mock là một nguồn dữ liệu chính thức** (provider), đồng hành với live. Production tắt mock. |
| Hosting đề xuất | Cloudflare Pages | Vercel (Next 15 chạy tốt nhất ở đây). Có thể đổi, xem mục 9. |

Mục tiêu "không hiển thị số giả như số thật" trong SPEC vẫn giữ nguyên. Mỗi dòng dữ liệu mang cột `source`, và giao diện hiện banner khi đang xem số mock (mục 4.3).

---

## 1. Tổng quan hệ thống

### 1.1 Kiến trúc

```
                   ┌───────────────────────────────────────────┐
 Người dùng ─────► │ seo.veagroup.global  (Next.js 15, Vercel) │
 (email + mật khẩu)│  • Server Components đọc dữ liệu          │
                   │  • Route Handlers: sync, uptime, export   │
                   └──────────────┬────────────────────────────┘
                                  │ @supabase/ssr (session cookie)
                                  ▼
 ┌─────────────────────────── Supabase ───────────────────────────┐
 │ Auth (email/mật khẩu, Admin tạo tài khoản) Postgres + RLS      │
 │ Vault (secret)                           pg_cron / Vercel Cron │
 └──────────────▲──────────────────────────────────────────────────┘
                │ upsert (service role, chỉ chạy trên server)
        ┌───────┴──────────────── DataProvider ───────────────────┐
        │ DATA_SOURCE=mock → MockProvider (sinh số có seed)        │
        │ DATA_SOURCE=live → LiveProvider → GSC API, GA4 Data API  │
        └─────────────────────────────────────────────────────────┘
```

Ba nguyên tắc xuyên suốt:

1. **Giao diện chỉ đọc từ Postgres**, không bao giờ gọi Google trực tiếp. Mock hay live thì giao diện không đổi dòng code nào.
2. **Mọi nguồn dữ liệu đi qua một interface `DataProvider`.** Đổi từ mock sang live chỉ là đổi biến môi trường và nhập key (mục 4).
3. **Secret chỉ ở server.** Trình duyệt không bao giờ thấy private key hay API key (nghiệm thu số 2 trong SPEC).

### 1.2 Thành phần chính

| Thành phần | Vai trò |
|---|---|
| **Next.js app** | Giao diện (8 trang theo SPEC mục 5) và API nội bộ |
| **Supabase Auth** | Đăng nhập email/mật khẩu, Admin tạo tài khoản, phân vai Viewer/Admin và trạng thái hoạt động/vô hiệu hóa qua bảng `profiles` |
| **Supabase Postgres** | Lưu domain, snapshot GSC/GA4 theo ngày, cảnh báo, uptime, lịch sử đồng bộ |
| **Provider layer** | Mock hoặc Live, cùng chuẩn dữ liệu đầu ra |
| **Sync jobs** | Định kỳ kéo dữ liệu, ghi vào Postgres, sau đó chạy luật sinh cảnh báo |
| **Rules engine** | Hàm thuần TypeScript sinh Alerts và SEO Actions từ số liệu |

### 1.3 Stack và phiên bản

- **Next.js 15.x** (React 19, App Router, TypeScript). Ghim `15.x`, không tự nâng lên bản chính tiếp theo.
- **Supabase**: `@supabase/ssr` và `@supabase/supabase-js`. Migration bằng Supabase CLI.
- **UI**: Tailwind CSS + shadcn/ui, biểu đồ bằng Recharts (hoặc Tremor). Dark/light theo hệ thống.
- **Kiểm tra dữ liệu**: Zod ở mọi biên (kết quả API, form).
- **Kiểm thử**: Vitest cho rules engine và mock generator, Playwright cho luồng chính.

Lưu ý riêng cho Next 15: `cookies()`, `headers()` và `params` là **bất đồng bộ** (phải `await`). `fetch` và GET Route Handler **không cache mặc định**, nên phải chủ động đặt `revalidate` hoặc `unstable_cache` cho các truy vấn nặng.

---

## 2. Nghiệp vụ

### 2.1 Đối tượng quản lý
- **27 domain** chia **6 nhóm** (Thuế/Pháp lý, Booking/KOL/KOC, Lifestyle/Giải trí, Sức khỏe/Y tế, Việc làm/Học tập, Bảo hiểm/Tài chính). Danh sách nằm trong DB, không viết cứng.
- Mỗi domain có thể được gắn với một property GA4. Một property GA4 có thể phục vụ nhiều domain (ví dụ nhóm Booking).

### 2.2 Quy trình nghiệp vụ chính

**A. Vòng đời dữ liệu (chạy nền)**
1. Job đồng bộ chạy theo lịch (mặc định 6 giờ một lần).
2. Provider lấy dữ liệu GSC và GA4 của từng domain cho khoảng ngày còn thiếu.
3. Chuẩn hóa và `upsert` vào `gsc_daily`, `gsc_queries`, `ga4_daily`.
4. Rules engine chạy trên dữ liệu mới, sinh hoặc đóng cảnh báo trong `alerts`.
5. Ghi một dòng `sync_runs` (thành công, thất bại, số dòng). Giao diện hiển thị "đồng bộ lần cuối lúc…".

**B. Theo dõi hằng ngày (người dùng)**
Overview → thấy cảnh báo → mở domain bị cảnh báo → xem keyword rơi hạng → xem SEO Actions đề xuất → xử lý bên ngoài hệ thống → đánh dấu cảnh báo đã xử lý.

**C. Quản trị**
Admin nhập kết nối → bấm Test → hệ thống báo trạng thái từng nguồn → Admin gắn property GA4 cho domain → chạy đồng bộ lần đầu → kiểm tra số khớp Search Console.

**D. Nghiên cứu đối thủ**
Chọn domain của mình → nhập tối đa 3 đối thủ → hệ thống kiểm tra hạn mức credit → gọi DataForSEO/KWP → lưu kết quả vào `competitor_runs` để xem lại, không gọi lại tốn phí.

### 2.3 Luật nghiệp vụ (lấy từ demo, ngưỡng đưa vào cấu hình)

**Trạng thái "Deployed"** của một domain, xét theo thứ tự ưu tiên:
1. `deployed_override = true` → Deployed. `false` → Chưa deploy (Admin ép tay).
2. Có dữ liệu GSC thật trong kỳ → Deployed.
3. Lần ping uptime gần nhất có `ok = true` → Deployed.
4. Còn lại → Chưa deploy.

**Cảnh báo** (cấu hình trong `alert_rules`, giá trị mặc định lấy từ demo, **chờ chốt** ở SPEC mục 11 câu 5):

| Loại | Điều kiện | Mức |
|---|---|---|
| `click_drop` | clicks giảm trên 20% so với kỳ liền trước | Critical nếu trên 30%, ngược lại High |
| `position_drop` | vị trí trung bình xấu đi trên 1,5 bậc | High |
| `slow_response` | thời gian phản hồi trung bình trên 500 ms | High nếu trên 1000 ms, ngược lại Medium |
| `site_down` | ping trả lỗi hoặc status 5xx trong N lần liên tiếp | Critical |
| `index_drop` | chỉ làm khi có nguồn dữ liệu index (SPEC mục 11, câu 6) | Medium |

Cảnh báo không trùng: cùng `domain + loại` đang `open` thì cập nhật chứ không tạo mới.

**SEO Actions**: sinh khi đọc, từ dữ liệu kỳ gần nhất, theo 5 luật trong SPEC mục 5.5 (CTR thấp, vị trí 11–20, vị trí trên 20, clicks cực thấp so với impressions…).

**Vị trí trung bình** phải tính **có trọng số theo impressions** khi gộp nhiều ngày. Không lấy trung bình cộng đơn giản các ngày, vì GSC tính theo impressions.

---

## 3. Database (Supabase / Postgres)

### 3.1 Sơ đồ quan hệ

```mermaid
erDiagram
  profiles ||--o{ audit_log : "thực hiện"
  domain_groups ||--o{ domains : "gồm"
  domains ||--o{ gsc_daily : ""
  domains ||--o{ gsc_queries : ""
  domains ||--o{ ga4_daily : ""
  domains ||--o{ uptime_checks : ""
  domains ||--o{ alerts : ""
  domains ||--o| ga4_property_domains : "gắn"
  ga4_properties ||--o{ ga4_property_domains : "phục vụ"
  alert_rules ||--o{ alerts : "sinh ra"
  integrations ||--o{ sync_runs : "chạy"
  domains ||--o{ competitor_runs : "so sánh"
```

### 3.2 Bảng

**Danh mục và cấu hình**

| Bảng | Cột chính | Ghi chú |
|---|---|---|
| `profiles` | `id` (= `auth.users.id`), `email`, `full_name`, `role` (`viewer`/`admin`) | Tạo tự động bằng trigger khi đăng nhập lần đầu. Mặc định `viewer`. |
| `domain_groups` | `id`, `name`, `slug`, `sort_order` | 6 nhóm ban đầu |
| `domains` | `id`, `hostname` (unique), `display_name`, `group_id`, `gsc_site_url`, `status` (`active`/`archived`), `deployed_override` (bool, null = tự động) | `gsc_site_url` dạng `sc-domain:ten.com` hoặc `https://ten.com/` |
| `ga4_properties` | `id`, `property_id` (unique), `display_name` | |
| `ga4_property_domains` | `property_id`, `domain_id` | `domain_id` unique: một domain chỉ gắn một property |
| `alert_rules` | `id`, `type`, `params` (jsonb), `enabled` | Ngưỡng nằm trong `params` |
| `app_settings` | `key`, `value` (jsonb) | Chu kỳ đồng bộ, giới hạn credit mỗi ngày, v.v. |
| `integrations` | `id`, `provider` (`gsc`/`ga4`/`dataforseo`/`kwp`), `status`, `last_ok_at`, `last_error`, `vault_secret_id` | **Không** chứa secret, chỉ giữ id tham chiếu tới Vault |

**Dữ liệu theo thời gian**

| Bảng | Khóa chính | Cột chính |
|---|---|---|
| `gsc_daily` | (`domain_id`, `date`) | `clicks`, `impressions`, `ctr`, `position`, `source` |
| `gsc_queries` | (`domain_id`, `date`, `query`) | `clicks`, `impressions`, `ctr`, `position`, `source` |
| `ga4_daily` | (`domain_id`, `date`) | `property_id`, `sessions`, `total_users`, `new_users`, `engaged_sessions`, `engagement_rate`, `avg_session_duration`, `source` |
| `uptime_checks` | `id` | `domain_id`, `checked_at`, `status_code`, `ok`, `response_ms`, `error` |

`source` nhận `mock`, `gsc` hoặc `ga4`. `ga4_daily` khóa theo domain chứ không theo property, vì một property gồm nhiều domain. Job đồng bộ tách bằng dimension `hostName` của GA4.

`gsc_queries` chỉ lưu **top 200 query mỗi domain mỗi ngày** để giữ số dòng ở mức khoảng 2 triệu dòng mỗi năm (27 × 200 × 365). Cần chốt thời gian lưu trữ (SPEC mục 11, câu 8) và có job xóa dữ liệu quá hạn.

**Vận hành**

| Bảng | Cột chính |
|---|---|
| `alerts` | `id`, `domain_id`, `type`, `severity`, `message`, `metrics` (jsonb), `period_start`, `period_end`, `status` (`open`/`acked`/`resolved`), `created_at`, `acked_by` |
| `sync_runs` | `id`, `provider`, `started_at`, `finished_at`, `status`, `rows_upserted`, `error`, `triggered_by` |
| `competitor_runs` | `id`, `your_domain_id`, `competitors` (text[]), `result` (jsonb), `credits_used`, `created_by`, `created_at` |
| `kw_research_runs` | `id`, `kind` (`ideas`/`competitor`), `seed`, `result` (jsonb), `credits_used`, `created_by`, `created_at` |
| `api_usage` | `provider`, `day`, `calls`, `credits` (khóa chính theo `provider`+`day`) |
| `audit_log` | `id`, `actor_id`, `action`, `entity`, `entity_id`, `diff` (jsonb), `created_at` |

### 3.3 Truy vấn tổng hợp

Viết thành hàm SQL (RPC), để Next gọi một lần thay vì kéo nhiều dòng về:

```sql
-- Tổng hợp theo domain cho một kỳ, kèm kỳ liền trước để tính chênh lệch
create function domain_summary(p_from date, p_to date)
returns table (
  domain_id uuid, clicks bigint, impressions bigint, ctr numeric, position numeric,
  prev_clicks bigint, prev_impressions bigint, prev_position numeric
) language sql stable as $$
  with cur as (
    select domain_id, sum(clicks) c, sum(impressions) i,
           sum(position * impressions) / nullif(sum(impressions),0) p
    from gsc_daily where date between p_from and p_to group by 1),
  prv as (
    select domain_id, sum(clicks) c, sum(impressions) i,
           sum(position * impressions) / nullif(sum(impressions),0) p
    from gsc_daily
    where date between p_from - (p_to - p_from + 1) and p_from - 1 group by 1)
  select cur.domain_id, cur.c, cur.i,
         cur.c::numeric / nullif(cur.i,0), cur.p,
         prv.c, prv.i, prv.p
  from cur left join prv using (domain_id);
$$;
```

### 3.4 Bảo mật dữ liệu (RLS)

| Bảng | Viewer | Admin | Service role (job) |
|---|---|---|---|
| Dữ liệu GSC/GA4, uptime, alerts, domains | Đọc | Đọc | Ghi |
| `alerts` (đổi trạng thái) | Không | Có | Có |
| `domains`, `ga4_*`, `alert_rules`, `app_settings` | Đọc | Ghi | Ghi |
| `integrations`, Vault | **Không thấy** | Chỉ thấy trạng thái, không thấy secret | Đọc secret |
| `profiles` | Chỉ dòng của mình | Tất cả, đổi được `role` | |

- Bật RLS cho **mọi** bảng, mặc định từ chối.
- **Không có đăng ký công khai.** Tắt "Allow new users to sign up" ở Supabase Auth, và trigger `before insert on auth.users` chỉ chấp nhận user có `app_metadata.provisioned_by_admin` (chỉ service role ghi được). `is_member()`/`is_admin()` chỉ tính tài khoản `status = 'active'`. Trigger DB không cho mất Admin hoạt động cuối cùng.
- Service role key chỉ có trong biến môi trường của server, không bao giờ có tiền tố `NEXT_PUBLIC_`.

---

## 4. Chiến lược dữ liệu mock (GSC và GA4)

### 4.1 Mục tiêu
Cho phép phát triển và demo **toàn bộ giao diện và luật nghiệp vụ** mà chưa cần quyền truy cập GSC/GA4 của 27 domain. Khi có quyền, chỉ cần bật live, không đụng vào giao diện.

### 4.2 Interface provider

```ts
// lib/providers/types.ts
export interface DataProvider {
  fetchGscDaily(d: Domain, from: string, to: string): Promise<GscDailyRow[]>
  fetchGscQueries(d: Domain, from: string, to: string, limit: number): Promise<GscQueryRow[]>
  fetchGa4Daily(p: Ga4Property, domains: Domain[], from: string, to: string): Promise<Ga4DailyRow[]>
  ping(d: Domain): Promise<UptimeResult>
}
// lib/providers/index.ts: chọn theo process.env.DATA_SOURCE ('mock' | 'live')
```

Cả hai provider trả về **cùng dạng đã chuẩn hóa** (đã đổi `impressions`, `position`… về tên cột của bảng). Phần sync không biết nó đang dùng provider nào.

### 4.3 Mock generator
- **Có seed cố định:** `hash(hostname + date)` → PRNG (ví dụ mulberry32), nên chạy lại ra đúng số cũ, test lặp lại được.
- **Đặc tính giống thật:** mức nền theo nhóm, xu hướng tăng hoặc giảm theo domain, chu kỳ theo ngày trong tuần (cuối tuần thấp), nhiễu ngẫu nhiên.
- **Mối quan hệ giữa các chỉ số hợp lý:** `ctr = clicks / impressions`; sessions GA4 khoảng 1,2 đến 1,6 lần clicks; vị trí trung bình dao động quanh mức riêng của domain.
- **Kịch bản cố ý để thử cảnh báo** (lấy từ dữ liệu mẫu của demo): `suaembe.com` giảm clicks 18–35% trong 7 ngày gần nhất, `vieclamcongnhan.com` xấu vị trí, `muabaohiem.net` phản hồi chậm, vài domain **không có dữ liệu** để kiểm trạng thái "Chưa deploy".
- **Keyword mock:** sinh từ mẫu câu tiếng Việt theo nhóm (ví dụ Thuế: "tra cứu mã số thuế", "nộp thuế online"), 200 từ mỗi domain mỗi ngày.
- **GA4:** các domain Booking dùng chung một property để kiểm thử mapping nhiều-một.
- Phạm vi mặc định: **27 domain × 180 ngày**.

### 4.4 Quy tắc an toàn
1. Mọi dòng mock ghi `source = 'mock'`.
2. Giao diện hiện **banner cố định** khi dữ liệu đang xem có dòng mock ("Đang xem dữ liệu mô phỏng").
3. Script seed **từ chối chạy** nếu `APP_ENV=production`.
4. Production đặt `DATA_SOURCE=live`. Nếu code ở production vô tình dùng `MockProvider`, ứng dụng dừng ngay khi khởi động.

### 4.5 Chuyển từ mock sang live (cutover)
1. Nhập key, bấm Test. Mỗi nguồn báo xanh.
2. Chọn một vài domain, đặt `DATA_SOURCE=live`, chạy đồng bộ lại 90 ngày.
3. So số với giao diện Search Console (sai lệch dưới 1%).
4. `delete from gsc_daily where source = 'mock'` (và các bảng tương ứng) cho những domain đã có dữ liệu thật.
5. Mở dần các domain còn lại.

---

## 5. Use case

Tác nhân: **Viewer (V)**, **Admin (A)**, **Hệ thống (H)** là các job chạy nền.

| ID | Use case | Tác nhân | Điều kiện đầu | Luồng chính | Kết quả |
|---|---|---|---|---|---|
| UC-01 | Đăng nhập | V, A | Admin đã tạo tài khoản | Mở site → nhập email, mật khẩu → (lần đầu) đổi mật khẩu → Overview | Có phiên. Sai thông tin hoặc tài khoản bị vô hiệu hóa thì bị từ chối. |
| UC-02 | Quản lý người dùng | A | Đã đăng nhập | Settings → Người dùng → tạo tài khoản (email + mật khẩu ban đầu), đổi `role`, đặt lại mật khẩu, vô hiệu hóa/kích hoạt lại | Tài khoản/`profiles` đổi, ghi `audit_log` (không chứa mật khẩu) |
| UC-03 | Xem Overview | V, A | Có dữ liệu | Mở trang chủ → xem KPI, biểu đồ 6 tháng, top domain, 3 cảnh báo mới nhất | Thấy tình hình toàn hệ thống |
| UC-04 | Chọn khoảng ngày | V, A | | Nhập từ/đến hoặc bấm 28 ngày, 3 tháng, 6 tháng | Mọi số liệu trên trang tính lại theo kỳ |
| UC-05 | Duyệt danh sách domain | V, A | | Vào "Tất cả" hoặc một nhóm → tìm theo tên, lọc theo nhóm → sắp xếp | Danh sách đã lọc |
| UC-06 | Xem chi tiết domain | V, A | Domain tồn tại | Bấm một dòng → xem chỉ số GSC/GA4, 2 biểu đồ, nhận xét tự động | Trang chi tiết. Nút quay lại về đúng trang trước. |
| UC-07 | Xem top keyword | V, A | Có `gsc_queries` | Trong trang chi tiết xem bảng keyword | Bảng keyword đã sắp xếp |
| UC-08 | Xem và lọc cảnh báo | V, A | | Alerts → lọc Critical/High/Medium/Tất cả | Danh sách cảnh báo. Huy hiệu sidebar = số Critical đang mở. |
| UC-09 | Xử lý cảnh báo | A | Cảnh báo `open` | Mở cảnh báo → Xác nhận đã xem hoặc Đã xử lý | `status` đổi, ghi người và thời điểm. *(Đề xuất mới, demo chưa có)* |
| UC-10 | Cấu hình ngưỡng cảnh báo | A | | Settings → Cảnh báo → sửa tham số → lưu | `alert_rules.params` đổi, lần đồng bộ sau áp dụng |
| UC-11 | Xem SEO Actions | V, A | Có dữ liệu GSC | Keywords → lọc theo domain → xem danh sách việc cần làm theo ưu tiên | Danh sách hành động |
| UC-12 | Xem uptime | V, A | | Mở lưới uptime của 27 domain | Mỗi ô: sống/chết và ms, kèm thời điểm kiểm tra |
| UC-13 | Xem GA4 | V, A | Domain đã gắn property | GA4 → chọn 7/28/90 ngày | Số liệu theo property, kèm % thay đổi so với kỳ trước |
| UC-14 | Gắn property GA4 cho domain | A | Đã kết nối GA4 | Settings → GA4 → tự dò property → gán domain, hoặc nhập JSON hàng loạt | `ga4_property_domains` cập nhật |
| UC-15 | Phân tích đối thủ | V, A | Còn credit | Chọn domain, nhập đến 3 đối thủ → Phân tích | Kết quả so sánh + keyword gap. Lưu `competitor_runs`. |
| UC-16 | Nghiên cứu keyword (KWP) | V, A | Còn credit | Nhập từ khóa hoặc domain đối thủ, chọn 50/100/200 → chạy | Bảng volume, CPC, độ khó. Sao chép được CSV. |
| UC-17 | Quản lý kết nối | A | | Settings → nhập key → Test → Lưu hoặc Xóa | Trạng thái xanh/đỏ. Secret vào Vault, không hiển thị lại. |
| UC-18 | Quản lý domain | A | | Thêm domain, đổi nhóm, bật tắt Deployed, lưu trữ | `domains` cập nhật, ghi `audit_log` |
| UC-19 | Xuất dữ liệu | V, A | | Chọn Overview hoặc một domain + kỳ → CSV hoặc JSON | Tải về file |
| UC-20 | Đồng bộ thủ công và xem lịch sử | A | | Bấm Sync → xem `sync_runs` | Dữ liệu mới và trạng thái chạy |
| UC-21 | Đồng bộ tự động | H | Đã cấu hình lịch | Cron gọi `/api/cron/sync` → provider lấy dữ liệu → upsert → chạy rules → sinh cảnh báo | Dữ liệu và cảnh báo mới. Ghi `sync_runs`. |
| UC-22 | Kiểm tra uptime định kỳ | H | | Cron gọi `/api/cron/uptime` → HTTP GET từng domain → ghi `uptime_checks` | Có `status_code` và `response_ms` thật |

### Luồng chi tiết cho hai use case quan trọng

**UC-21 Đồng bộ tự động**
1. Cron gọi `/api/cron/sync` kèm `CRON_SECRET`. Sai secret thì trả 401.
2. Tạo dòng `sync_runs` trạng thái `running`.
3. Với mỗi domain `active`: tính khoảng ngày còn thiếu (từ ngày cuối cùng đã có đến hôm nay trừ 3 ngày vì GSC trễ), gọi provider, `upsert`.
4. Một domain lỗi **không dừng cả job**. Ghi lỗi riêng, tiếp tục domain kế.
5. Chạy rules engine, mở hoặc cập nhật cảnh báo, đóng cảnh báo mà điều kiện đã hết.
6. Cập nhật `sync_runs` (`success` hoặc `partial` hoặc `failed`).

**UC-17 Quản lý kết nối**
1. Admin dán JSON service account hoặc key.
2. Server (không phải trình duyệt) kiểm tra định dạng, gọi thử API.
3. Thành công: lưu vào Vault, ghi `integrations.status = ok`. Thất bại: trả lỗi rõ nguyên nhân (thiếu quyền, sai định dạng, hết credit).
4. Sau đó giao diện chỉ hiện trạng thái. Muốn đổi thì "Thay mới", không bao giờ xem lại secret cũ.

---

## 6. Cấu trúc dự án

```
vea-seo/
├─ src/
│  ├─ app/
│  │  ├─ (auth)/login/page.tsx
│  │  ├─ auth/signout/route.ts
│  │  ├─ (dashboard)/
│  │  │  ├─ layout.tsx                 # sidebar, topbar, banner mock
│  │  │  ├─ page.tsx                   # Overview
│  │  │  ├─ domains/page.tsx
│  │  │  ├─ domains/[hostname]/page.tsx
│  │  │  ├─ groups/[slug]/page.tsx
│  │  │  ├─ alerts/page.tsx
│  │  │  ├─ keywords/page.tsx          # SEO Actions + Uptime + KWP
│  │  │  ├─ ga4/page.tsx
│  │  │  ├─ competitors/page.tsx
│  │  │  └─ settings/...
│  │  └─ api/
│  │     ├─ cron/sync/route.ts
│  │     ├─ cron/uptime/route.ts
│  │     └─ export/route.ts
│  ├─ lib/
│  │  ├─ supabase/{server,client,admin}.ts
│  │  ├─ providers/{types,index}.ts
│  │  ├─ providers/mock/{generator,gsc,ga4}.ts
│  │  ├─ providers/live/{google-auth,gsc,ga4,dataforseo,kwp}.ts
│  │  ├─ rules/{alerts,seo-actions,deployed}.ts   # hàm thuần, dễ test
│  │  └─ queries/                       # gọi RPC, trả kiểu đã định nghĩa
│  ├─ components/
│  └─ middleware.ts                     # làm mới phiên, chặn người chưa đăng nhập
├─ supabase/
│  ├─ migrations/
│  └─ seed.sql                          # nhóm, 27 domain, luật cảnh báo mặc định
└─ scripts/seed-mock.ts                 # sinh dữ liệu mock (chặn ở production)
```

Biến môi trường: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (chỉ server), `DATA_SOURCE`, `APP_ENV`, `CRON_SECRET`.

---

## 7. Lộ trình theo giai đoạn

Ước lượng thô cho **1 đến 2 dev**, tính theo tuần làm việc. Cần tính lại sau khi trả lời các câu hỏi mở (mục 10).

| GĐ | Tên | Thời gian | Mục tiêu |
|---|---|---|---|
| P0 | Nền tảng | 0,5 tuần | Có site chạy thật trên subdomain, sau đăng nhập |
| P1 | Database và mock | 1 tuần | Có dữ liệu mock đủ để làm giao diện |
| P2 | Giao diện lõi | 1,5 tuần | Overview, danh sách và chi tiết domain |
| P3 | Cảnh báo, hành động, uptime | 1 tuần | Hệ thống tự phát hiện vấn đề |
| P4 | GA4 và mapping | 1 tuần | Trang GA4, gắn property |
| P5 | Kết nối live (GSC và GA4) | 1,5 tuần | **Chuyển từ mock sang số thật** |
| P6 | Đối thủ và keyword | 1,5 tuần | Competitor, KWP, kiểm soát credit |
| P7 | Hoàn thiện và go-live | 1 tuần | Xuất dữ liệu, hardening, nghiệm thu |

Tổng khoảng 9 tuần. Ở cuối P3 đã có bản demo dùng được với dữ liệu mock để trình bày cho người yêu cầu.

### P0 — Nền tảng
- Tạo repo Next 15, TypeScript, Tailwind, shadcn/ui. Cấu hình ESLint và CI.
- Tạo project Supabase. Bật Email provider, tắt đăng ký công khai. Tạo bảng `profiles` kèm trigger. Tạo Admin đầu tiên bằng `npm run bootstrap:admin`.
- `middleware.ts` chặn mọi route khi chưa đăng nhập. Header bảo mật và `noindex`.
- Deploy lên Vercel, trỏ `seo.veagroup.global` (cần quyền DNS, SPEC câu 3).
- **Xong khi:** người ngoài domain không vào được. Người trong domain đăng nhập thấy trang trống kèm sidebar.

### P1 — Database và mock
- Viết migration cho toàn bộ bảng mục 3, bật RLS và policy.
- `seed.sql`: 6 nhóm, 27 domain, `alert_rules` mặc định.
- Dựng `DataProvider`, `MockProvider` và script `seed-mock` (180 ngày × 27 domain). Test generator bằng Vitest (cùng seed ra cùng số, quan hệ giữa các chỉ số hợp lý).
- Hàm SQL `domain_summary` và các truy vấn tổng hợp.
- **Xong khi:** `select` từ `gsc_daily` ra số hợp lý cho cả 27 domain, và RLS chặn đúng (kiểm thử bằng hai tài khoản Viewer và Admin).

### P2 — Giao diện lõi (SPEC 5.1 đến 5.3)
- Layout, sidebar, dark/light, responsive, bộ chọn khoảng ngày (lưu trong URL query để chia sẻ link).
- Overview: KPI, 2 biểu đồ, top domain.
- Danh sách tất cả, trang nhóm, tìm kiếm và lọc.
- Chi tiết domain: chỉ số, biểu đồ, bảng top keyword, nhận xét tự động.
- Banner "dữ liệu mô phỏng".
- **Xong khi:** mọi trang đọc từ DB (không còn `genMonthly` hay số ngẫu nhiên trong giao diện, đây là lỗi tôi đã chỉ ra ở demo).

### P3 — Cảnh báo, hành động, uptime (SPEC 5.4, 5.5)
- Rules engine (`alerts.ts`, `seo-actions.ts`, `deployed.ts`) kèm test đơn vị cho từng ngưỡng.
- `/api/cron/sync` chạy mock provider, sinh cảnh báo, ghi `sync_runs`.
- `/api/cron/uptime` ping thật phía server, ghi `status_code` và `response_ms`.
- Trang Alerts (lọc, xác nhận, xử lý), SEO Actions, lưới Uptime.
- Trang Settings: ngưỡng cảnh báo.
- **Xong khi:** các kịch bản mock (suaembe giảm clicks…) sinh đúng cảnh báo, và một domain trả lỗi 500 được báo là "chết".
- 👉 **Mốc demo cho người yêu cầu.**

### P4 — GA4 và mapping (SPEC 5.6)
- `MockProvider` cho GA4 (nhiều domain chung một property).
- Trang GA4: kỳ 7/28/90 ngày và % so với kỳ trước.
- Settings: gắn property thủ công, nhập và xuất JSON hàng loạt.
- **Xong khi:** gắn, gỡ, đổi property thì số liệu GA4 của domain đổi theo.

### P5 — Kết nối live GSC và GA4
- Chuẩn bị phía Google (SPEC và hướng dẫn trước đó): tạo service account, bật API, thêm email vào từng property GSC/GA4.
- `LiveProvider`: ký JWT trên server, gọi `searchAnalytics.query` và `runReport`, chuẩn hóa về cùng dạng như mock. Xử lý dạng `sc-domain:` và `https://`, phân trang, giới hạn hạn mức, thử lại khi lỗi tạm thời.
- Settings → Kết nối: nhập key → Test → lưu Vault → hiển thị trạng thái (UC-17).
- Backfill 90 ngày. Làm theo quy trình cutover mục 4.5, bắt đầu từ 1–2 domain.
- Tự dò property GA4 từ tài khoản.
- **Xong khi:** số của ít nhất 3 domain khớp Search Console và GA4 (sai lệch dưới 1%), và không còn dòng `mock` của những domain đó.

### P6 — Đối thủ và keyword (SPEC 5.5, 5.7)
- Tích hợp DataForSEO và KWP ở server. **Chốt trước** quyền dùng Worker KWP hiện tại (SPEC câu 4).
- Bộ đếm `api_usage`, giới hạn hằng ngày, xác nhận trước khi gọi tốn phí, hiển thị số dư credit.
- Trang Competitor và keyword research. Lưu kết quả để xem lại không tốn credit.
- **Xong khi:** vượt giới hạn ngày thì bị chặn kèm thông báo rõ, và ngắt một nguồn thì trang khác vẫn dùng bình thường.

### P7 — Hoàn thiện và go-live
- Xuất CSV/JSON (UC-19), nhật ký thao tác (`audit_log`), trang lịch sử đồng bộ.
- Rà soát bảo mật: CSP, escape dữ liệu ngoài (React đã escape mặc định, **không** dùng `dangerouslySetInnerHTML` với dữ liệu từ GSC/đối thủ), kiểm tra RLS, kiểm tra không lộ secret trong bundle và DevTools.
- Kiểm thử E2E bằng Playwright cho các luồng chính. Chạy đủ 8 tiêu chí nghiệm thu của SPEC mục 10.
- Tài liệu vận hành: cách thêm domain, thay key, đọc `sync_runs`, xử lý khi sync lỗi.
- **Xong khi:** đạt toàn bộ tiêu chí nghiệm thu và production đặt `DATA_SOURCE=live`.

---

## 8. Ánh xạ SPEC → lộ trình

| Mục SPEC | Nội dung | Giai đoạn |
|---|---|---|
| 5.1, 5.2, 5.3 | Overview, danh sách, chi tiết domain | P2 |
| 5.4 | Alerts | P3 |
| 5.5 | Keywords, SEO Actions, Uptime | P3 (KWP ở P6) |
| 5.6 | GA4 | P4 |
| 5.7 | Competitor | P6 |
| 5.8 | Settings, xuất dữ liệu | P3, P4, P5, P7 |
| 6 | Xác thực và phân quyền | P0, P1 |
| 7, 8 | Kiến trúc, phi chức năng | Xuyên suốt, rà ở P7 |
| 10 | Tiêu chí nghiệm thu | P7 |

---

## 9. Rủi ro và quyết định cần chốt

| Rủi ro | Ảnh hưởng | Cách giảm |
|---|---|---|
| Chưa có quyền truy cập GSC/GA4 của đủ 27 domain | P5 trễ | Làm mock trước (P1–P4). Xin quyền song song từ P0. |
| Hạn mức và độ trễ của GSC (2–3 ngày, giới hạn dòng) | Số lệch hoặc thiếu | Đồng bộ theo ngày, chỉ lấy top 200 query, ghi rõ "dữ liệu đến ngày…" |
| Job đồng bộ quá dài so với giới hạn thời gian của serverless | Job bị cắt | Chia theo domain hoặc theo lô, mỗi lần gọi một phần. Chuyển sang Supabase Edge Function hoặc `pg_cron` nếu cần. |
| Vercel Cron bản miễn phí chỉ chạy tối đa một lần mỗi ngày | Không đủ 6 giờ/lần | Dùng gói trả phí, hoặc `pg_cron` + `pg_net` của Supabase gọi route đồng bộ |
| Số dòng `gsc_queries` tăng nhanh | Chậm, tốn dung lượng | Giới hạn top 200, đánh index theo (`domain_id`, `date`), job xóa dữ liệu quá hạn |
| Mock bị nhầm với số thật | Quyết định sai | `source` trên từng dòng, banner bắt buộc, production chặn `MockProvider` |
| Lệ thuộc Worker KWP của dự án khác | Mất tính năng nếu họ đổi hoặc tắt | Chốt quyền sử dụng hoặc dựng proxy riêng trước P6 |

**Quyết định cần chốt trước khi bắt đầu:**
1. **Hosting:** Vercel (đề xuất), hay vẫn Cloudflare qua OpenNext, hay VPS riêng? Ảnh hưởng P0.
2. **Cron:** Vercel Cron (cần gói trả phí) hay `pg_cron` của Supabase?
3. **Gói Supabase:** miễn phí đủ cho giai đoạn mock, nhưng production nên dùng gói trả phí (sao lưu, không bị tạm dừng khi ít dùng).

---

## 10. Câu hỏi mở

Các câu 1 đến 10 của SPEC mục 11 vẫn còn hiệu lực. Những câu sau quyết định thứ tự làm việc:

- **Câu 1** (ai dùng, bao nhiêu người, ai là Admin) → quy mô phân quyền ở P1.
- **Câu 3** (ai quản lý DNS) → chặn P0.
- **Câu 4** (Worker KWP) → chặn P6.
- **Câu 7** (key thuộc tài khoản nào) → chặn P5.
- **Câu 8** (giữ lịch sử bao lâu) → quy định retention ở P1.

Cần hỏi thêm:
11. Có bao nhiêu người cùng đăng nhập một lúc và có cần đồng bộ gần thời gian thực không (nếu có, chu kỳ 6 giờ là chưa đủ)?
12. Cảnh báo cần gửi ra ngoài (email, Slack, Telegram) hay chỉ xem trên web? (Nếu cần, thêm một giai đoạn nhỏ sau P3.)
