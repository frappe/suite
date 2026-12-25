import { defineAsyncComponent } from 'vue'

import { saveDataEnabled } from '@/platform/data-saver'
import { whenIdle } from '@/platform/idle'

const loadEditor = async () =>
  (await import('@/apps/mail/components/ComposeMailEditor.vue')).default

export const LazyComposeMailEditor = defineAsyncComponent(loadEditor)

export function warmComposeEditor(): void {
  if (saveDataEnabled()) return
  whenIdle(() => void loadEditor().catch(() => {}))
}
