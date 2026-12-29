import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { replaceOverride } from '../seo/apply'
import { loadApplied } from '../seo/applied'
import { dbAutoStore } from '../seo/autorun-io'

vi.mock('server-only', () => ({}))

type Res = { data?: unknown; error?: { message: string; code?: string } | null }

/** Giả supabase-js: mỗi truy vấn lấy kết quả kế tiếp, lỗi nằm trong `error` (không ném). */
function fake(...results: Res[]) {
  const calls: [string, ...unknown[]][][] = []
  const sb = {
    from() {
      const log: [string, ...unknown[]][] = []
      calls.push(log)
      const res = { data: null, error: null, ...results[calls.length - 1] }
      const q: unknown = new Proxy({}, {
        get: (_t, name: string) => name === 'then'
          ? (ok: (v: unknown) => unknown) => Promise.resolve(res).then(ok)
          : (...args: unknown[]) => { log.push([name, ...args]); return q },
      })
      return q
    },
  }
  return { sb: sb as unknown as SupabaseClient, calls }
}

const NEW = { site: 'bookingkoc.com.vn', path: '/a', field: 'title', value: 'Mới', original: 'Đang thấy', userId: 'u1' }
const OLD: Res = { data: [{ id: 'old', original: 'Gốc' }] }
const down = { error: { message: 'mất kết nối' } }

describe('replaceOverride', () => {
  it('ghi được: trả id, giữ giá trị gốc của bản cũ', async () => {
    const f = fake(OLD, { data: { id: 'new' } })
    expect(await replaceOverride(f.sb, NEW)).toEqual({ id: 'new' })
    expect(f.calls[1][0][1]).toMatchObject({ original: 'Gốc' })
    expect(f.calls).toHaveLength(2)
  })

  it('không đóng được bản cũ: báo lỗi, không ghi bản mới', async () => {
    const f = fake(down)
    expect(await replaceOverride(f.sb, NEW)).toMatchObject({ error: expect.stringContaining('mất kết nối') })
    expect(f.calls).toHaveLength(1)
  })

  it('ghi bản mới lỗi: khôi phục bản cũ', async () => {
    const f = fake(OLD, down, { data: [{ id: 'old' }] })
    const out = await replaceOverride(f.sb, NEW)
    expect(out).toMatchObject({ error: expect.stringContaining('bản cũ đã được giữ lại') })
    expect(f.calls[2]).toContainEqual(['update', { status: 'applied', reverted_at: null }])
    expect(f.calls[2]).toContainEqual(['in', 'id', ['old']])
  })

  it('ghi lỗi mà không có bản cũ: không khôi phục gì', async () => {
    const f = fake({ data: [] }, down)
    expect(await replaceOverride(f.sb, NEW)).toEqual({ error: 'mất kết nối' })
    expect(f.calls).toHaveLength(2)
  })

  it('khôi phục cũng lỗi, hoặc không dòng nào đổi: nói rõ trang đang mất sửa đổi', async () => {
    for (const back of [down, { data: [] }]) {
      const out = await replaceOverride(fake(OLD, down, back).sb, NEW)
      expect(out).toMatchObject({ error: expect.stringContaining('TRANG /a CỦA bookingkoc.com.vn ĐANG MẤT SỬA ĐỔI') })
    }
  })

  it('đã có bản khác đang áp dụng: không nói là mất sửa đổi', async () => {
    const out = await replaceOverride(fake(OLD, down, { error: { message: 'duplicate key', code: '23505' } }).sb, NEW)
    expect((out as { error: string }).error).toContain('đã có một bản khác')
    expect((out as { error: string }).error).not.toContain('ĐANG MẤT')
  })
})

describe('loadApplied', () => {
  it('thiếu cột batch_id thì đọc lại không có cột đó', async () => {
    const rows = [{ id: '1' }]
    expect(await loadApplied(fake({ error: { message: 'batch_id' } }, { data: rows }).sb, 'demo')).toEqual(rows)
  })
  it('cả hai truy vấn lỗi thì ném, không trả rỗng', async () => {
    await expect(loadApplied(fake(down, down).sb, 'demo')).rejects.toThrow('mất kết nối')
  })
})

describe('dbAutoStore đọc trường error', () => {
  it('saveSetting lỗi thì ném', async () => {
    await expect(dbAutoStore(fake(down).sb, null).saveSetting('demo', { enabledAt: null, lastRun: null })).rejects.toThrow('mất kết nối')
  })
  it('revert lỗi thì ném', async () => {
    await expect(dbAutoStore(fake(down).sb, null).revert(['1'])).rejects.toThrow('mất kết nối')
  })
  it('không dòng nào đổi và bản vẫn đang áp dụng thì ném', async () => {
    await expect(dbAutoStore(fake({ data: [] }, { data: [{ id: '1' }] }).sb, null).revert(['1'])).rejects.toThrow('vẫn đang áp dụng')
  })
  it('bản đã được hoàn tác từ trước thì không coi là lỗi', async () => {
    await expect(dbAutoStore(fake({ data: [] }, { data: [] }).sb, null).revert(['1'])).resolves.toBeUndefined()
  })
})
