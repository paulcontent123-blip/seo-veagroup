'use client'
import Link from 'next/link'
import { useState, useTransition } from 'react'
import { ackAlert, resolveAlert, type AlertActionState } from './actions'

const btn = 'rounded-lg border border-line px-2.5 py-1 text-xs hover:bg-line/50 disabled:opacity-50'

export function AlertActions({ id, status, hostname }: { id: string; status: 'open' | 'acked' | 'resolved'; hostname: string }) {
  const [err, setErr] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const run = (f: () => Promise<AlertActionState>) => start(async () => { const r = await f(); setErr(r?.error ?? null) })

  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5">
      {status === 'open' && <button disabled={pending} onClick={() => run(() => ackAlert(id))} className={btn}>Xác nhận</button>}
      {status !== 'resolved' && (
        <button disabled={pending} className={btn} onClick={() => {
          if (confirm(`Đánh dấu "${hostname}" là đã xử lý?\n\nNếu điều kiện cảnh báo vẫn còn ở lần đồng bộ sau, hệ thống sẽ mở một cảnh báo mới.`)) run(() => resolveAlert(id))
        }}>Đã xử lý</button>
      )}
      <Link href={`/audit/${encodeURIComponent(hostname)}`} className={btn}>Quét SEO</Link>
      <Link href={`/tasks?new=1&alert=${id}&host=${encodeURIComponent(hostname)}`} className={btn}>Tạo việc</Link>
      {err && <span role="alert" className="basis-full text-right text-[11px] text-bad">{err}</span>}
    </div>
  )
}
