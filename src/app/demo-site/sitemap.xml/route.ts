import { appBaseUrl } from '@/lib/seo/store'
import { DEMO_PAGES, demoPath } from '../content'

export const dynamic = 'force-dynamic'

export function GET() {
  const urls = DEMO_PAGES.map(p => `<url><loc>${appBaseUrl()}${demoPath(p.slug)}</loc></url>`).join('')
  return new Response(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`, {
    headers: { 'content-type': 'application/xml' },
  })
}
