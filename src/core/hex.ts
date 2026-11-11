/** 十六进制与字节的互转。允许空格、换行、冒号、0x 前缀，方便从文档里粘贴向量。 */

export function parseHex(text: string): Uint8Array {
  const cleaned = text.replace(/0x/gi, '').replace(/[\s:,_-]/g, '')
  if (cleaned.length % 2 !== 0) {
    throw new Error(`十六进制长度必须是偶数，当前 ${cleaned.length} 位`)
  }
  if (!/^[0-9a-fA-F]*$/.test(cleaned)) {
    throw new Error('包含非十六进制字符')
  }
  const out = new Uint8Array(cleaned.length / 2)
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(cleaned.slice(i * 2, i * 2 + 2), 16)
  }
  return out
}

export function toHex(bytes: ArrayLike<number>): string {
  let out = ''
  for (let i = 0; i < bytes.length; i++) {
    out += (bytes[i] as number).toString(16).padStart(2, '0')
  }
  return out
}

/** 按字节分组，便于阅读：`0011 2233 4455` */
export function toHexSpaced(bytes: ArrayLike<number>, group = 2): string {
  const parts: string[] = []
  for (let i = 0; i < bytes.length; i += group) {
    const chunk: number[] = []
    for (let j = i; j < Math.min(i + group, bytes.length); j++) chunk.push(bytes[j] as number)
    parts.push(toHex(chunk))
  }
  return parts.join(' ')
}
