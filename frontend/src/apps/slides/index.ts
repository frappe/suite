import { defineComponent, h } from 'vue'

import { router } from '@/apps/slides/router'
import { trackLoadedAssets } from '@/apps/slides/utils/loadedAssets'
import { claimSlidesCachesFor, clearVisitedCopies } from '@/apps/slides/utils/serviceWorker'
import type { DocumentTypeDefinition } from '@/platform/contracts'
import { getCookieSessionUser } from '@/platform/session'
import { translate as __ } from '@/platform/translation'

router.beforeEach(async () => {
  const user = getCookieSessionUser()

  if (user) {
    await claimSlidesCachesFor(user).catch(() => {})
  } else if (navigator.onLine) {
    await clearVisitedCopies().catch(() => {})
  }
})

trackLoadedAssets()

const SlidesIcon = defineComponent({
  name: 'SlidesDocumentIcon',
  setup: () => () =>
    h('span', {
      class: 'lucide-presentation size-4',
      'aria-hidden': 'true',
    }),
})

export const slidesDocument: DocumentTypeDefinition = {
  key: 'slides',
  contentDoctype: 'Presentation',
  newLabel: () => __('Presentation'),
  icon: SlidesIcon,
  hasTemplates: true,
  loadSurface: async () => (await import('@/apps/slides/surface/SlidesSurface.vue')).default,
  loadUnsavedWork: async () => (await import('@/apps/slides/recovery/UnsavedWork.vue')).default,
  listUnsavedCopies: async () => (await import('@/apps/slides/recovery/copies')).copyEntries(),
  forgetNode: (nodeId) => void forgetOfflineCopy(nodeId),
}

async function forgetOfflineCopy(nodeId: string) {
  try {
    const store = await import('@/apps/slides/stores/offlineCopy')
    await store.removeNodeOfflineCopy(nodeId)
  } catch {}
}
