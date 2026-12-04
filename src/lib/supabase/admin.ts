import 'server-only'
import { createClient } from '@supabase/supabase-js'

/** Service role: bỏ qua RLS. CHỈ dùng trong job đồng bộ / seed, không bao giờ để lộ ra trình duyệt. */
export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('Thiếu NEXT_PUBLIC_SUPABASE_URL hoặc SUPABASE_SERVICE_ROLE_KEY')
  return createClient(url, key, { auth: { persistSession: false } })
}
