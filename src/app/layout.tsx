import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'VEA SEO · Growth Dashboard',
  description: 'Theo dõi SEO cho các website của VEA Group',
  robots: { index: false, follow: false }, // công cụ nội bộ
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi" suppressHydrationWarning>
      <body className="antialiased">
        {/* Áp giao diện đã chọn trước khi vẽ để không bị chớp. Chuỗi cố định, không chứa dữ liệu ngoài. */}
        <script dangerouslySetInnerHTML={{ __html: "try{var t=localStorage.getItem('theme');if(t==='dark'||t==='light')document.documentElement.dataset.theme=t}catch(e){}" }} />
        {children}
      </body>
    </html>
  )
}
