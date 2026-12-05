# VEA SEO Dashboard

Dashboard theo dõi SEO cho 27 website của VEA Group. Next.js 15 + Supabase.

- Đặc tả: [SPEC.md](SPEC.md) · Lộ trình: [ROADMAP.md](ROADMAP.md)
- Bản demo gốc (HTML một file): [legacy/vea-seo-final.html](legacy/vea-seo-final.html)

## Chạy nhanh (không cần Supabase)

```bash
npm install
npm run dev        # http://localhost:3000
```

Khi chưa đặt `NEXT_PUBLIC_SUPABASE_URL`, app dùng **dữ liệu mô phỏng trong bộ nhớ** và bỏ qua đăng nhập (chỉ ở ngoài production). Giao diện luôn hiện banner "Dữ liệu mô phỏng".

## Chạy với Supabase

1. Tạo project Supabase. Ở Authentication: bật **Email** provider, **tắt** "Allow new users to sign up" và "Confirm email".
2. Copy `.env.example` → `.env.local`, điền URL, anon key, service role key.
3. Áp migration và seed: `supabase db push` rồi chạy `supabase/seed.sql` (SQL Editor hoặc `psql`).
4. Nạp dữ liệu mock: `npm run seed:mock`.
5. Tạo quản trị viên đầu tiên (mật khẩu truyền qua biến môi trường, không lưu vào file):
   ```bash
   BOOTSTRAP_ADMIN_PASSWORD='...' npm run bootstrap:admin -- --email <email-admin>
   ```
   Tài khoản này phải đổi mật khẩu ở lần đăng nhập đầu. Người dùng khác do Admin tạo ở **Settings → Người dùng**.
6. `npm run dev` rồi đăng nhập.

## Chạy cron thủ công

Hai route tự cập nhật dữ liệu, chỉ chạy khi gửi đúng `CRON_SECRET` (chuỗi ngẫu nhiên ≥ 16 ký tự, đặt trong `.env.local`, **không dán vào chat hay commit**):

```bash
curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/sync     # kéo GSC/GA4, tính cảnh báo
curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/uptime   # ping thật từng domain
```

Mã trả về: `401` sai/thiếu secret · `503` server chưa cấu hình `CRON_SECRET` hoặc Supabase · `409` đang có lần đồng bộ khác chạy, hoặc `APP_ENV=production` mà `DATA_SOURCE=mock` · `501` `DATA_SOURCE=live` (chưa có, P5).
Lần sync đầu trên DB trống tự nạp 180 ngày, không cần `seed:mock` (script đó vẫn dùng được). Lịch chạy tự động (Vercel Cron / `pg_cron`) chưa cấu hình, chờ chốt hosting.
Nếu trước đó đã chạy `seed:mock`, bảng `uptime_checks` đang chứa số mô phỏng: xóa một lần (`delete from uptime_checks;`) trước khi bắt đầu ping thật ở môi trường thật.

## Lệnh

| Lệnh | Việc |
|---|---|
| `npm run dev` / `build` / `start` | Next.js |
| `npm test` | Vitest: mock generator, luật cảnh báo, tổng hợp |
| `npm run typecheck` / `lint` | Kiểm tra mã |
| `npm run gen:seed` | Sinh lại `supabase/seed.sql` từ `src/lib/catalog.ts` |
| `npm run seed:mock` | Nạp dữ liệu mock vào Supabase (từ chối chạy khi `APP_ENV=production`) |

## Cấu trúc

- `src/lib/providers`, `src/lib/mock`: nguồn dữ liệu (mock hiện có, live ở P5)
- `src/lib/rules`: luật cảnh báo, gợi ý SEO, trạng thái deployed (hàm thuần, có test)
- `src/lib/repo`: giao diện đọc dữ liệu; `supabase.ts` (RLS) hoặc `memory.ts` (dev)
- `supabase/migrations`: schema + RLS · `supabase/seed.sql`: nhóm, 27 domain, luật mặc định
