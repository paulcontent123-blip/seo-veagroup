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

1. Tạo project Supabase, bật Google OAuth (Authentication → Providers).
2. Copy `.env.example` → `.env.local`, điền URL, anon key, service role key.
3. Áp migration và seed: `supabase db push` rồi chạy `supabase/seed.sql` (SQL Editor hoặc `psql`).
4. Nạp dữ liệu mock: `npm run seed:mock`.
5. `npm run dev`. Đăng nhập bằng email `@veagroup.global`.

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
