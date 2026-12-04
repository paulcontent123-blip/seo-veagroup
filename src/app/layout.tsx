import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'VEA SEO · Growth Dashboard',
  description: 'Theo dõi SEO cho các website của VEA Group',
  robots: { index: false, follow: false }, // công cụ nội bộ
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi">
      <body className="antialiased">{children}</body>
    </html>
  )
}
