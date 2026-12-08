import { computed } from 'vue'

import { useFrappeAccount } from '@/platform/frappe-account'
import { translate as __ } from '@/platform/translation'

export function useFrappeSite() {
  const { site } = useFrappeAccount()
  return computed(() => site.value ?? __('ERPNext'))
}
