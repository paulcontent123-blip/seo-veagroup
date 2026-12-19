import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { instrument, logInstanceAge, MIN_LOG_MS, perfPage, timed } from '../perf'

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
let log: ReturnType<typeof vi.spyOn>
const lines = () => log.mock.calls.map(c => String(c[0]))

beforeEach(() => { log = vi.spyOn(console, 'log').mockImplementation(() => undefined) })
afterEach(() => { log.mockRestore(); delete process.env.PERF_LOG })

describe('PERF_LOG tắt (mặc định)', () => {
  it('timed chỉ gọi hàm gốc, không log', async () => {
    expect(await timed('x', async () => { await sleep(5); return 42 })).toBe(42)
    expect(lines()).toEqual([])
  })
  it('instrument trả lại đúng đối tượng cũ, không bọc gì', () => {
    const o = { a: async () => 1, n: 3 }
    expect(instrument(o, 'repo')).toBe(o)
  })
  it('perfPage gọi trang gốc, không log', async () => {
    const page = vi.fn(async (x: number) => x * 2)
    expect(await perfPage('p', page)(21)).toBe(42)
    expect(lines()).toEqual([])
  })
  it('PERF_LOG khác "1" cũng là tắt; logInstanceAge không log', async () => {
    process.env.PERF_LOG = 'true'
    await timed('x', async () => { await sleep(5) })
    logInstanceAge()
    expect(lines()).toEqual([])
  })
  it('lỗi vẫn được ném nguyên vẹn', async () => {
    const err = new Error('hỏng')
    await expect(timed('x', () => Promise.reject(err))).rejects.toBe(err)
  })
})

describe('PERF_LOG=1', () => {
  beforeEach(() => { process.env.PERF_LOG = '1' })

  it('timed ghi đúng một dòng "[perf] tên số-ms" và trả kết quả', async () => {
    expect(await timed('repo.alerts', async () => { await sleep(15); return 'kq' })).toBe('kq')
    expect(lines()).toHaveLength(1)
    expect(lines()[0]).toMatch(/^\[perf\] repo\.alerts \d+ms$/)
    expect(Number(/ (\d+)ms$/.exec(lines()[0])![1])).toBeGreaterThanOrEqual(10)
  })
  it('lỗi: vẫn ghi dòng thời gian và ném lại đúng lỗi gốc', async () => {
    const err = new Error('boom')
    await expect(timed('q', async () => { await sleep(10); throw err })).rejects.toBe(err)
    expect(lines()).toHaveLength(1)
  })
  it(`bỏ dòng dưới ${MIN_LOG_MS} ms`, async () => {
    await timed('nhanh', async () => 1)
    expect(lines()).toEqual([])
  })
  it('tên được làm sạch: không có ký tự lạ, xuống dòng hay khoảng trắng; cắt ngắn', async () => {
    await timed('a b\nc<script>' + 'x'.repeat(100), async () => { await sleep(5) })
    const line = lines()[0]
    expect(line).not.toMatch(/[<>\n]/)
    expect(line.split(' ')).toHaveLength(3) // [perf], tên (không có khoảng trắng), số ms
    expect(line).toMatch(/^\[perf\] [A-Za-z0-9._:-]{1,60} \d+ms$/)
  })
  it('instrument: bọc hàm, giữ giá trị khác, giữ this, không ghi tham số', async () => {
    const secret = 'nguoidung@example.com'
    const o = {
      tasksSupported: true,
      prefix: 'p-',
      async find(who: string) { await sleep(8); return this.prefix + who },
      sync: (n: number) => n + 1,
    }
    const w = instrument(o, 'repo')
    expect(w).not.toBe(o)
    expect(w.tasksSupported).toBe(true)
    expect(await w.find(secret)).toBe('p-' + secret)
    expect(w.sync(1)).toBe(2)
    expect(lines()).toHaveLength(1)
    expect(lines()[0]).toMatch(/^\[perf\] repo\.find \d+ms$/)
    expect(lines().join('\n')).not.toContain('example.com')
  })
  it('instrument: lỗi của hàm bất đồng bộ được ném lại và vẫn ghi dòng', async () => {
    const err = new Error('db')
    const w = instrument({ q: async () => { await sleep(6); throw err } }, 'repo')
    await expect(w.q()).rejects.toBe(err)
    expect(lines()[0]).toMatch(/^\[perf\] repo\.q \d+ms$/)
  })
  it('perfPage ghi page.<tên> và chuyển nguyên tham số', async () => {
    const page = vi.fn(async (a: number, b: string) => { await sleep(6); return `${a}${b}` })
    expect(await perfPage('audit', page)(1, 'x')).toBe('1x')
    expect(page).toHaveBeenCalledWith(1, 'x')
    expect(lines()[0]).toMatch(/^\[perf\] page\.audit \d+ms$/)
  })
  it('logInstanceAge ghi tuổi tiến trình', () => {
    logInstanceAge()
    expect(lines()[0]).toMatch(/^\[perf\] instance\.age \d+ms$/)
  })
})
