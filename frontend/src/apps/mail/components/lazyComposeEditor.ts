import type { Ref } from 'vue'

import { saveDataEnabled } from '@/platform/data-saver'
import { whenIdle } from '@/platform/idle'
import { handleLoadFailure } from '@/platform/load-failure/handled'
import { defineLazyPart } from '@/platform/load-failure/lazyPart'

const loadEditor = async () =>
  (await import('@/apps/mail/components/ComposeMailEditor.vue')).default

export const LazyComposeMailEditor = defineLazyPart(loadEditor)

export function warmReplyEditor(isMobile: Ref<boolean>): void {
  if (saveDataEnabled()) return
  whenIdle(() => {
    const load = isMobile.value
      ? import('@/apps/mail/components/mobile/QuickReply.vue')
      : loadEditor()
    load.catch(handleLoadFailure)
  })
}
