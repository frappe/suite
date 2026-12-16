import { useMediaQuery } from '@vueuse/core'

export const PHONE_QUERY =
  '(hover: none) and (pointer: coarse) and (max-width: 767.98px), (hover: none) and (pointer: coarse) and (max-height: 499.98px)'

export function usePhone() {
  return useMediaQuery(PHONE_QUERY)
}
