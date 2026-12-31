/** 网络域：TCP 序号、TLS 原语、事件循环、渲染计算。 */

export * from './eventloop'
export * from './render'
export * from './tls'

/** TCP 标志位（只列本板块用到的） */
export const TCP_FLAG = {
  FIN: 0x01,
  SYN: 0x02,
  RST: 0x04,
  PSH: 0x08,
  ACK: 0x10,
} as const

/** 32 位序号加法，自动回绕 */
export function seqAdd(seq: number, delta: number): number {
  return (seq + delta) >>> 0
}

/** 把标志位拼成名字，例如 0x12 → "SYN|ACK" */
export function flagNames(flags: number): string {
  const names: string[] = []
  if (flags & TCP_FLAG.FIN) names.push('FIN')
  if (flags & TCP_FLAG.SYN) names.push('SYN')
  if (flags & TCP_FLAG.RST) names.push('RST')
  if (flags & TCP_FLAG.PSH) names.push('PSH')
  if (flags & TCP_FLAG.ACK) names.push('ACK')
  return names.length > 0 ? names.join('|') : '—'
}
