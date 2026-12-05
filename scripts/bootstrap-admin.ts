// Tạo tài khoản Admin đầu tiên (spec 002, 4.3).
// Chạy:  npm run bootstrap:admin -- --email <email>            (mật khẩu lấy từ BOOTSTRAP_ADMIN_PASSWORD)
//        BOOTSTRAP_ADMIN_PASSWORD='...' npm run bootstrap:admin -- --email x@y.com
// Email/mật khẩu không được lưu vào file hay git. Mật khẩu KHÔNG bị áp chính sách độ dài (bạn chọn),
// nhưng tài khoản luôn bị buộc đổi mật khẩu ở lần đăng nhập đầu.
import { createClient } from '@supabase/supabase-js'
import { provisionUser } from '../src/lib/users/provision'

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('Thiếu NEXT_PUBLIC_SUPABASE_URL hoặc SUPABASE_SERVICE_ROLE_KEY (đặt trong .env.local)')
  const email = (arg('email') ?? process.env.BOOTSTRAP_ADMIN_EMAIL ?? '').trim().toLowerCase()
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD ?? arg('password') ?? ''
  const force = process.argv.includes('--force')
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Thiếu hoặc sai --email')
  if (!password) throw new Error('Thiếu mật khẩu: đặt biến môi trường BOOTSTRAP_ADMIN_PASSWORD')

  const sb = createClient(url, key, { auth: { persistSession: false } })
  const { count, error: ce } = await sb.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'admin').eq('status', 'active')
  if (ce) throw new Error(`Không đọc được profiles (đã áp migration chưa?): ${ce.message}`)
  if ((count ?? 0) > 0 && !force) throw new Error('Đã có quản trị viên. Thêm --force nếu thật sự cần tạo thêm.')

  const created = await provisionUser(sb, email, password, 'admin')
  if ('error' in created) throw new Error(`Không tạo được tài khoản: ${created.error}`)
  await sb.from('audit_log').insert({ actor_id: null, action: 'user.bootstrap_admin', entity: 'profile', entity_id: created.id, diff: { email } })
  console.log(`Đã tạo quản trị viên ${email}. Tài khoản sẽ phải đổi mật khẩu ở lần đăng nhập đầu.`)
}

main().catch(e => { console.error(e.message ?? e); process.exit(1) })
