import { NextResponse } from 'next/server'
import { checkCronAuth } from './auth'

export function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

/** Trả về Response nếu phải dừng (401/503), null nếu được phép chạy. */
export function cronGuard(request: Request): NextResponse | null {
  const auth = checkCronAuth(request.headers.get('authorization'), process.env.CRON_SECRET)
  if (auth === 'not_configured') return json({ error: 'CRON_SECRET chưa được cấu hình đúng trên server.' }, 503)
  if (auth === 'unauthorized') return json({ error: 'Unauthorized' }, 401)
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return json({ error: 'Chưa cấu hình Supabase (NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY).' }, 503)
  }
  return null
}
