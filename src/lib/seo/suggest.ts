import type { PageData } from './parse'
import { DESC_MAX, DESC_MIN, TITLE_MAX, TITLE_MIN } from './rules'

/** Bản NHÁP theo luật để người sửa tiếp, không phải nội dung hoàn chỉnh. Không bịa thông tin: chỉ ghép từ chính trang. */

function cut(s: string, max: number): string {
  if (s.length <= max) return s
  const at = s.slice(0, max + 1).lastIndexOf(' ')
  return s.slice(0, at > max * 0.6 ? at : max).replace(/[\s,;:|·–-]+$/, '')
}

function fromPath(path: string): string {
  const last = path.split('?')[0].split('/').filter(Boolean).pop() ?? ''
  const words = last.replace(/\.[a-z]+$/i, '').replace(/[-_]+/g, ' ').trim()
  return words ? words[0].toUpperCase() + words.slice(1) : ''
}

export function suggestTitle(page: Pick<PageData, 'h1' | 'title' | 'path'>, brand: string): string {
  const base = page.h1[0] || fromPath(page.path) || page.title || brand
  const withBrand = base.toLowerCase().includes(brand.toLowerCase()) ? base : `${base} | ${brand}`
  if (withBrand.length > TITLE_MAX) return cut(base, TITLE_MAX)
  return withBrand.length >= TITLE_MIN ? withBrand : `${withBrand} · Thông tin chi tiết`
}

export function suggestDescription(page: Pick<PageData, 'textSample' | 'h1' | 'title' | 'path'>, brand: string): string {
  let text = page.textSample || page.h1[0] || fromPath(page.path) || page.title || brand
  if (text.length < DESC_MIN) text = `${text.replace(/[.!?]+$/, '')}. Xem thông tin chi tiết và cập nhật mới nhất tại ${brand}.`
  return cut(text, DESC_MAX)
}
