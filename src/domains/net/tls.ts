/**
 * 网络域 · TLS 需要的密码学原语：SHA-256、HMAC-SHA256、HKDF、HKDF-Expand-Label。
 *
 * 全部是真实实现（FIPS 180-4 / RFC 2104 / RFC 5869 / RFC 8446），不是玩具。
 * 关卡里玩家手算结构字段（长度、标签长度、上下文长度），HMAC 这种机器规模运算
 * 由玩家显式授权机器代做并记入 delegated。
 */

export function bytesToHex(bytes: readonly number[]): string {
  return bytes.map((value) => (value & 0xff).toString(16).padStart(2, '0')).join('')
}

export function hexToBytes(hex: string): number[] {
  const clean = hex.replace(/[^0-9a-fA-F]/g, '')
  if (clean.length % 2 !== 0) throw new Error('hex 长度必须是偶数')
  const out: number[] = []
  for (let i = 0; i < clean.length; i += 2) {
    out.push(Number.parseInt(clean.slice(i, i + 2), 16))
  }
  return out
}

export function ascii(text: string): number[] {
  return Array.from(text, (char) => char.charCodeAt(0) & 0xff)
}

function rotr(value: number, bits: number): number {
  return ((value >>> bits) | (value << (32 - bits))) >>> 0
}

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
])

/** SHA-256：输入字节数组，输出 32 字节摘要 */
export function sha256(message: readonly number[]): number[] {
  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ])
  const length = message.length
  const paddedLength = (((length + 9 + 63) >> 6) << 6) >>> 0
  const data = new Uint8Array(paddedLength)
  for (let i = 0; i < length; i++) data[i] = (message[i] as number) & 0xff
  data[length] = 0x80
  const view = new DataView(data.buffer)
  const bitLength = length * 8
  view.setUint32(paddedLength - 8, Math.floor(bitLength / 0x100000000))
  view.setUint32(paddedLength - 4, bitLength >>> 0)

  const w = new Uint32Array(64)
  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4)
    for (let i = 16; i < 64; i++) {
      const w15 = w[i - 15] as number
      const w2 = w[i - 2] as number
      const s0 = (rotr(w15, 7) ^ rotr(w15, 18) ^ (w15 >>> 3)) >>> 0
      const s1 = (rotr(w2, 17) ^ rotr(w2, 19) ^ (w2 >>> 10)) >>> 0
      w[i] = ((w[i - 16] as number) + s0 + (w[i - 7] as number) + s1) >>> 0
    }
    let a = h[0] as number
    let b = h[1] as number
    let c = h[2] as number
    let d = h[3] as number
    let e = h[4] as number
    let f = h[5] as number
    let g = h[6] as number
    let hh = h[7] as number
    for (let i = 0; i < 64; i++) {
      const s1 = (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) >>> 0
      const ch = ((e & f) ^ (~e & g)) >>> 0
      const temp1 = (hh + s1 + ch + (K[i] as number) + (w[i] as number)) >>> 0
      const s0 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) >>> 0
      const maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0
      const temp2 = (s0 + maj) >>> 0
      hh = g
      g = f
      f = e
      e = (d + temp1) >>> 0
      d = c
      c = b
      b = a
      a = (temp1 + temp2) >>> 0
    }
    h[0] = ((h[0] as number) + a) >>> 0
    h[1] = ((h[1] as number) + b) >>> 0
    h[2] = ((h[2] as number) + c) >>> 0
    h[3] = ((h[3] as number) + d) >>> 0
    h[4] = ((h[4] as number) + e) >>> 0
    h[5] = ((h[5] as number) + f) >>> 0
    h[6] = ((h[6] as number) + g) >>> 0
    h[7] = ((h[7] as number) + hh) >>> 0
  }
  const out: number[] = []
  for (let i = 0; i < 8; i++) {
    const value = h[i] as number
    out.push((value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff)
  }
  return out
}

/** HMAC-SHA256（RFC 2104） */
export function hmacSha256(key: readonly number[], message: readonly number[]): number[] {
  let k = key.length > 64 ? sha256(key) : [...key]
  if (k.length < 64) k = [...k, ...new Array<number>(64 - k.length).fill(0)]
  const inner = k.map((byte) => byte ^ 0x36)
  const outer = k.map((byte) => byte ^ 0x5c)
  return sha256([...outer, ...sha256([...inner, ...message])])
}

/** HKDF-Extract(salt, IKM)（RFC 5869） */
export function hkdfExtract(salt: readonly number[], ikm: readonly number[]): number[] {
  const realSalt = salt.length > 0 ? salt : new Array<number>(32).fill(0)
  return hmacSha256(realSalt, ikm)
}

/** HKDF-Expand(PRK, info, length)（RFC 5869） */
export function hkdfExpand(
  prk: readonly number[],
  info: readonly number[],
  length: number,
): number[] {
  const out: number[] = []
  let block: number[] = []
  let counter = 1
  while (out.length < length) {
    block = hmacSha256(prk, [...block, ...info, counter])
    out.push(...block)
    counter += 1
  }
  return out.slice(0, length)
}

/**
 * TLS 1.3 的 HkdfLabel 结构（RFC 8446 §7.1）：
 *   struct {
 *     uint16 length = Length;
 *     opaque label<7..255> = "tls13 " + Label;
 *     opaque context<0..255> = Context;
 *   } HkdfLabel;
 */
export function hkdfLabelInfo(label: string, context: readonly number[], length: number): number[] {
  const labelBytes = ascii(`tls13 ${label}`)
  return [
    (length >>> 8) & 0xff,
    length & 0xff,
    labelBytes.length & 0xff,
    ...labelBytes,
    context.length & 0xff,
    ...context,
  ]
}

/** HKDF-Expand-Label(Secret, Label, Context, Length) */
export function hkdfExpandLabel(
  secret: readonly number[],
  label: string,
  context: readonly number[],
  length: number,
): number[] {
  return hkdfExpand(secret, hkdfLabelInfo(label, context, length), length)
}
