import { useMediaQuery } from '@vueuse/core'

export const PHONE_ACTION = 'max-sm:!h-9'

export const PHONE_ACTION_TABS = 'max-sm:[&>div]:p-0.5 max-sm:[&_[data-slot=tab-button]>span]:h-8'

export const isPhoneWidth = useMediaQuery('(max-width: 767px)')

export { useScreenSize } from '@/composables/useScreenSize'
