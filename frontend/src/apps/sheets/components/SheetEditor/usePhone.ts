import { useMediaQuery } from '@vueuse/core'

export const PHONE_QUERY =
  '(pointer: coarse) and (max-width: 767.98px), (pointer: coarse) and (max-height: 499.98px)'

export function usePhone() {
  return useMediaQuery(PHONE_QUERY)
}
