import { computed, inject } from 'vue'

import type { UserResource } from '@/apps/mail/types'
import { useScreenSize } from '@/apps/mail/utils/composables'

export const useRowLayout = (
  row: () => { selectable: boolean; hideAvatar: boolean; isSelected: boolean },
) => {
  const user = inject<UserResource>('$user')
  if (!user) throw new Error('Missing required user provider')
  const { isMobile } = useScreenSize()

  const isFullWidth = computed(() => !(user.data.show_reading_pane || isMobile.value))
  const showCheckbox = computed(() => !isMobile.value && row().selectable)
  const showAvatar = computed(
    () => !row().hideAvatar && (isMobile.value || (!row().selectable && !row().isSelected)),
  )
  const showLeading = computed(() => showCheckbox.value || row().isSelected || showAvatar.value)

  return { isMobile, isFullWidth, showCheckbox, showAvatar, showLeading }
}
