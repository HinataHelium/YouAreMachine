/**
 * S-box 的推导，而不是抄表。
 *
 * FIPS-197 §5.1.1 定义 SubBytes 为两步：
 *   1. 取 GF(2^8) 中的乘法逆元（0 映射为 0）
 *   2. 仿射变换：s = b ⊕ rotl(b,1) ⊕ rotl(b,2) ⊕ rotl(b,3) ⊕ rotl(b,4) ⊕ 0x63
 *
 * 我们在启动时现算，并在单测里与 FIPS-197 Table 4/5 逐字节比对。
 * 这样"这张表从哪来"在代码里是透明的 —— 也是 A2 支线关卡的计算内核。
 */

import { inv } from './gf'

/** 8 位循环左移 */
export function rotl8(x: number, n: number): number {
  const v = x & 0xff
  const s = n % 8
  return ((v << s) | (v >>> (8 - s))) & 0xff
}

/** 仿射变换的常量 0x63 = 0110 0011 */
export const AFFINE_CONSTANT = 0x63

/** 对已取逆的字节 b 做仿射变换 */
export function affine(b: number): number {
  const x = b & 0xff
  return (x ^ rotl8(x, 1) ^ rotl8(x, 2) ^ rotl8(x, 3) ^ rotl8(x, 4) ^ AFFINE_CONSTANT) & 0xff
}

/** 按位展开的仿射变换，供教学面板逐位显示 */
export function affineBits(b: number): number[] {
  const x = b & 0xff
  const out: number[] = []
  for (let i = 0; i < 8; i++) {
    const bit = (j: number) => (x >> ((i + j) % 8)) & 1
    const c = (AFFINE_CONSTANT >> i) & 1
    out.push(bit(0) ^ bit(4) ^ bit(5) ^ bit(6) ^ bit(7) ^ c)
  }
  return out
}

export function buildSbox(): Uint8Array {
  const table = new Uint8Array(256)
  for (let a = 0; a < 256; a++) {
    table[a] = affine(inv(a))
  }
  return table
}

export function invertTable(table: Uint8Array): Uint8Array {
  const out = new Uint8Array(256)
  for (let i = 0; i < 256; i++) out[table[i] as number] = i
  return out
}

/** 前向 S-box，S[0x63] = 0xfb */
export const SBOX: Uint8Array = buildSbox()

/** 逆 S-box，InvS[0xfb] = 0x63 */
export const INV_SBOX: Uint8Array = invertTable(SBOX)
