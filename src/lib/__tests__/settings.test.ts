import { afterEach, describe, expect, it } from 'vitest'
import { digest, parseRecipients, sendEmail } from '../notify/email'
import { toCsv } from '../settings/csv'
import { thresholdSchema, toRuleParams } from '../settings/thresholds'

const good = { clickHigh: '20', clickCritical: '30', positionDiff: '1.5', minClicks: '20', minImpressions: '100', slowMs: '500', slowHighMs: '1000', minChecks: '3', consecutive: '3' }

describe('ngưỡng cảnh báo', () => {
  it('nhận số từ form và đổi sang params đúng tên cột', () => {
    const v = thresholdSchema.parse(good)
    expect(toRuleParams(v).click_drop).toEqual({ high_pct: 20, critical_pct: 30, min_clicks: 20 })
    expect(toRuleParams(v).slow_response).toEqual({ threshold_ms: 500, high_ms: 1000, min_checks: 3 })
  })
  it('từ chối giá trị vô lý', () => {
    for (const bad of [{ clickCritical: '20' }, { clickHigh: '0' }, { slowHighMs: '400' }, { consecutive: '2.5' }, { positionDiff: 'abc' }]) {
      expect(thresholdSchema.safeParse({ ...good, ...bad }).success, JSON.stringify(bad)).toBe(false)
    }
  })
})

describe('toCsv', () => {
  it('có BOM, thoát dấu phẩy và nháy, chặn công thức Excel; số âm giữ nguyên', () => {
    const out = toCsv(['a', 'b'], [['x,y', 'nói "gì"'], ['=HYPERLINK("x")', -5], ['@cmd', null]])
    expect(out.startsWith('﻿a,b\r\n')).toBe(true)
    expect(out).toContain('"x,y","nói ""gì"""')
    expect(out).toContain('"\'=HYPERLINK(""x"")",-5')
    expect(out).toContain("'@cmd,\r\n")
  })
})

describe('email cảnh báo', () => {
  const saved = { ...process.env }
  afterEach(() => { process.env = { ...saved } })

  it('đọc danh sách nhận: tách, bỏ trùng, kiểm định dạng, tối đa 10', () => {
    expect(parseRecipients(' A@x.com, b@x.com; a@x.com ')).toEqual({ value: ['a@x.com', 'b@x.com'] })
    expect(parseRecipients('abc')).toHaveProperty('error')
    expect(parseRecipients(Array.from({ length: 11 }, (_, i) => `u${i}@x.com`).join(','))).toHaveProperty('error')
  })
  it('ghi rõ khi cảnh báo sinh từ dữ liệu mô phỏng', () => {
    const m = digest([{ hostname: 'a.com', message: 'Clicks giảm' }], true)
    expect(m.subject).toContain('[DỮ LIỆU MÔ PHỎNG]')
    expect(m.text).toContain('a.com: Clicks giảm')
    expect(digest([{ hostname: 'a.com', message: 'x' }], false).subject).not.toContain('MÔ PHỎNG')
  })
  it('chưa cấu hình thì không gọi mạng; Resend từ chối thì trả lý do', async () => {
    delete process.env.RESEND_API_KEY
    let called = false
    const spy = (async () => { called = true; return new Response('{}') }) as typeof fetch
    expect(await sendEmail(['a@x.com'], 's', 't', spy)).toHaveProperty('error')
    expect(called).toBe(false)
    process.env.RESEND_API_KEY = 'k'
    process.env.ALERT_EMAIL_FROM = 'seo@x.com'
    const deny = (async () => new Response('{"message":"domain not verified"}', { status: 403 })) as typeof fetch
    expect(await sendEmail(['a@x.com'], 's', 't', deny)).toEqual({ error: 'Resend từ chối (403): domain not verified' })
  })
})

import { parseMapping } from '../settings/ga4-map'

describe('mapping GA4', () => {
  it('đọc JSON, chuẩn hóa tên miền, bỏ trùng trong cùng property', () => {
    expect(parseMapping('{"555351728":["https://www.NoThue.com/","nothue.com","tracuunothue.com"]}'))
      .toEqual({ value: { '555351728': ['nothue.com', 'tracuunothue.com'] } })
  })
  it('từ chối JSON sai, ID không phải số, domain ở hai property, danh sách rỗng', () => {
    for (const bad of ['{', '[]', '{}', '{"abc":["a.com"]}', '{"123456":[]}', '{"123456":["x"]}', '{"123456":["a.com"],"654321":["a.com"]}']) {
      expect(parseMapping(bad), bad).toHaveProperty('error')
    }
  })
})
