import { useMediaQuery } from '@vueuse/core'

export const isPhoneWidth = useMediaQuery('(max-width: 767px)')
