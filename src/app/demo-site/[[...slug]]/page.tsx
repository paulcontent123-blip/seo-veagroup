import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { appBaseUrl } from '@/lib/seo/store'
import { DEMO_PAGES, demoPath } from '../content'

export const dynamic = 'force-dynamic'

type Params = Promise<{ slug?: string[] }>

async function findPage(params: Params) {
  const slug = ((await params).slug ?? []).join('/')
  return DEMO_PAGES.find(p => p.slug === slug)
}

/**
 * Đây là phần mà một website thật cần thêm (Hướng B): hỏi CRM xem trang có ghi đè không.
 * Lỗi hoặc chậm thì dùng nội dung mặc định, website không bao giờ hỏng vì CRM.
 */
async function getSeoOverride(path: string): Promise<{ title?: string; description?: string }> {
  const key = process.env.SEO_SITE_KEY
  if (!key) return {}
  try {
    const res = await fetch(`${appBaseUrl()}/api/public/seo?path=${encodeURIComponent(path)}`, {
      headers: { 'x-seo-key': key }, cache: 'no-store', signal: AbortSignal.timeout(2500),
    })
    return res.ok ? await res.json() : {}
  } catch {
    return {}
  }
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const page = await findPage(params)
  if (!page) return {}
  const path = demoPath(page.slug)
  const over = await getSeoOverride(path)
  const title = over.title ?? page.title
  return {
    title,
    description: over.description ?? page.description,   // null: gỡ mô tả kế thừa từ ứng dụng
    robots: { index: true, follow: true },
    alternates: { canonical: `${appBaseUrl()}${path}` },
    openGraph: { title },
  }
}

export default async function DemoSitePage({ params }: { params: Params }) {
  const page = await findPage(params)
  if (!page) notFound()
  return (
    <div className="mx-auto max-w-2xl space-y-6 p-6">
      <p className="rounded-lg border border-warn/30 bg-warn/10 px-3 py-2 text-xs text-warn">
        Website MẪU để minh họa công cụ SEO. Mọi nội dung là hư cấu.
      </p>
      <nav className="flex flex-wrap gap-4 text-sm">
        {DEMO_PAGES.map(p => <Link key={p.slug} href={demoPath(p.slug)} className="text-accent">{p.nav}</Link>)}
      </nav>
      {page.h1 ? <h1 className="text-2xl font-bold">{page.h1}</h1> : <div className="text-2xl font-bold">{page.nav}</div>}
      <p>{page.body}</p>
    </div>
  )
}
