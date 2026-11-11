/**
 * GF(2^8) 有限域运算。
 *
 * 元素是 GF(2) 上的多项式，字节的每一位就是一个系数。
 * 加法 = 按位异或（没有进位，这是和整数运算最根本的区别）。
 * 乘法 = 多项式相乘后对不可约多项式取模。
 *
 * 全部与 FIPS-197 §4 一致。
 */

/** m(x) = x^8 + x^4 + x^3 + x + 1 */
export const AES_MODULUS = 0x11b

/** x^8 mod m(x) = x^4 + x^3 + x + 1 = 0x1b，乘法溢出时折回用 */
export const REDUCTION = 0x1b

/** 乘 2 —— 也就是乘 x。左移一位，溢出则折回。 */
export function xtime(a: number): number {
  return ((a << 1) ^ (a & 0x80 ? REDUCTION : 0)) & 0xff
}

/** 有限域乘法。俄罗斯农民乘法：8 轮移位 + 条件异或。 */
export function mul(a: number, b: number): number {
  let multiplicand = a & 0xff
  let multiplier = b & 0xff
  let product = 0
  for (let i = 0; i < 8; i++) {
    if (multiplier & 1) product ^= multiplicand
    multiplicand = xtime(multiplicand)
    multiplier >>= 1
  }
  return product & 0xff
}

/** 有限域幂。平方-乘法，指数按位从低到高消费。 */
export function pow(base: number, exponent: number): number {
  let result = 1
  let factor = base & 0xff
  let e = exponent
  while (e > 0) {
    if (e & 1) result = mul(result, factor)
    factor = mul(factor, factor)
    e >>= 1
  }
  return result
}

/**
 * 乘法逆元。a^254 即 a^(2^8 - 2)，因为 a^255 = 1 对任意非零 a 成立。
 * 约定 inv(0) = 0：有限域里 0 没有逆元，AES 在构造 S-box 时把 0 映射到 0。
 */
export function inv(a: number): number {
  if ((a & 0xff) === 0) return 0
  return pow(a, 254)
}

/** 验证 a ⊗ inv(a) == 1；a 为 0 时返回 true（按约定） */
export function isInverse(a: number): boolean {
  return (a & 0xff) === 0 || mul(a, inv(a)) === 1
}
