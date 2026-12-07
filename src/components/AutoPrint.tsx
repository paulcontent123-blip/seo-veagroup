'use client'
import { useEffect } from 'react'

/** Mở hộp thoại in (chọn "Lưu dưới dạng PDF") khi trang được mở với ?print=1. Chờ biểu đồ vẽ xong. */
export function AutoPrint() {
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has('print')) return
    const t = setTimeout(() => window.print(), 1200)
    return () => clearTimeout(t)
  }, [])
  return null
}
