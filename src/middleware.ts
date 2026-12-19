import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { timed } from './lib/perf'

const PUBLIC = ['/login']

/** Route cron tự xác thực bằng CRON_SECRET (jobs/guard.ts), không đi qua đăng nhập. Chỉ đúng prefix này. */
const CRON_PREFIX = '/api/cron/'
/** Site mẫu là trang công khai; API cho website tự xác thực bằng khóa. */
const isOpen = (path: string) =>
  path.startsWith(CRON_PREFIX) || path === '/api/public/seo' || path === '/demo-site' || path.startsWith('/demo-site/')

export async function middleware(request: NextRequest) {
  if (isOpen(request.nextUrl.pathname)) return NextResponse.next()

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

  // Chưa cấu hình Supabase: chỉ cho phép khi KHÔNG phải production (chế độ dev với dữ liệu mock).
  if (!url || !anon) {
    if (process.env.APP_ENV === 'production') {
      return new NextResponse('Chưa cấu hình xác thực.', { status: 503 })
    }
    return NextResponse.next()
  }

  let response = NextResponse.next({ request })
  const supabase = createServerClient(url, anon, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(list) {
        list.forEach(({ name, value }) => request.cookies.set(name, value))
        response = NextResponse.next({ request })
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options))
      },
    },
  })

  const isPublic = PUBLIC.some(p => request.nextUrl.pathname.startsWith(p))
  // Trang thường: getClaims() kiểm chữ ký phiên ngay tại chỗ (khóa ES256), không gọi máy chủ Auth ở mỗi yêu cầu.
  // Phiên bị thu hồi vẫn bị chặn vì layout và mọi thao tác ghi dùng getUser().
  // Trang đăng nhập phải hỏi máy chủ, nếu không phiên đã thu hồi sẽ bị đá qua lại giữa "/" và "/login".
  const user = isPublic
    ? (await timed('middleware.getUser', () => supabase.auth.getUser())).data.user
    : (await timed('middleware.getClaims', () => supabase.auth.getClaims())).data?.claims

  if (!user && !isPublic) {
    const to = request.nextUrl.clone()
    to.pathname = '/login'
    to.search = ''
    return NextResponse.redirect(to)
  }
  if (user && request.nextUrl.pathname === '/login') {
    const to = request.nextUrl.clone()
    to.pathname = '/'
    return NextResponse.redirect(to)
  }
  return response
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)'],
}
