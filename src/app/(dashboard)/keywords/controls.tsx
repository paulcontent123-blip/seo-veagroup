'use client'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useTransition } from 'react'
import { withToast } from '@/components/toast'
import { checkUptimeNow } from './actions'

const box = 'rounded-md border border-line bg-bg px-2.5 py-1.5 text-xs'

/** Chọn xong là lọc ngay (như demo), giữ nguyên bộ lọc của khung khác. */
export function DomainSelect({ param, value, empty, options }: { param: string; value: string; empty: string; options: { value: string; label: string }[] }) {
  const router = useRouter()
  const path = usePathname()
  const search = useSearchParams()
  const [pending, start] = useTransition()
  return (
    <select aria-label={empty} value={value} disabled={pending} className={box} onChange={e => {
      const q = new URLSearchParams(search)
      if (e.target.value) q.set(param, e.target.value)
      else q.delete(param)
      start(() => router.push(q.size ? `${path}?${q}` : path, { scroll: false }))
    }}>
      <option value="">{empty}</option>
      {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  )
}

export function RefreshButton() {
  const router = useRouter()
  const [pending, start] = useTransition()
  return <button type="button" disabled={pending} onClick={() => start(() => router.refresh())} className={`${box} font-semibold hover:text-accent disabled:opacity-60`}>{pending ? 'Đang tải…' : 'Làm mới'}</button>
}

export function CheckNowButton() {
  const [pending, start] = useTransition()
  return (
    <button type="button" disabled={pending} onClick={() => start(async () => { await withToast(checkUptimeNow) })}
      className={`${box} font-semibold hover:text-accent disabled:opacity-60`}>
      {pending ? 'Đang kiểm tra…' : 'Kiểm tra ngay'}
    </button>
  )
}
