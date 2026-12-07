import { redirect } from 'next/navigation'

// Quản lý domain nằm trong trang Settings (theo giao diện demo).
export default function Page() {
  redirect('/settings')
}
