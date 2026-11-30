import { PIN_HEADER } from '@/apps/slides/utils/slidesCaches'

export function fetchPinned(url, signal) {
  return fetch(url, { headers: { [PIN_HEADER]: '1' }, signal })
}
