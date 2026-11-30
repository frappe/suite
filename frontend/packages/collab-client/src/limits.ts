import type { Limits } from './frames'

export function sizeCheck(
  limits: Limits | null,
  bytes: number,
): 'fits' | 'too_large' | 'near_full' {
  if (!limits) {
    return 'fits'
  }

  if (bytes > limits.edit_max) {
    return 'too_large'
  }

  const uncompacted = limits.state_bytes + limits.tail_bound + bytes
  if (uncompacted > limits.state_max) {
    return 'near_full'
  }

  return 'fits'
}
