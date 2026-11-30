const ID_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789'

export function newItemId(): string {
  let id = ''
  while (id.length < 10) {
    for (const b of crypto.getRandomValues(new Uint8Array(10))) {
      if (b < 252 && id.length < 10) id += ID_CHARS[b % ID_CHARS.length]
    }
  }
  return id
}

export function newItemNumber(): number {
  const [hi = 0, lo = 0] = crypto.getRandomValues(new Uint32Array(2))
  return (hi & 0xffff) * 2 ** 32 + lo || 1
}
