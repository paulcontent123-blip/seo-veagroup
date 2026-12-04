// PRNG không trạng thái: cùng khóa → luôn cùng số. Dùng để mock lặp lại được (ROADMAP 4.3).

export function fnv1a(str: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/** Số ngẫu nhiên [0,1) xác định theo khóa. */
export function rnd(key: string): number {
  let a = fnv1a(key) + 0x6d2b79f5
  a = Math.imul(a ^ (a >>> 15), a | 1)
  a ^= a + Math.imul(a ^ (a >>> 7), a | 61)
  return ((a ^ (a >>> 14)) >>> 0) / 4294967296
}

/** Số trong [min,max] xác định theo khóa. */
export function between(key: string, min: number, max: number): number {
  return min + rnd(key) * (max - min)
}
