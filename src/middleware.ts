import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

const PUBLIC = ['/login', '/auth/callback']

export async function middleware(request: NextRequest) {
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

  // getUser() xác thực với server Supabase (không tin cookie như getSession)
  const { data: { user } } = await supabase.auth.getUser()
  const isPublic = PUBLIC.some(p => request.nextUrl.pathname.startsWith(p))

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
