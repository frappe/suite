import { saveDataEnabled } from '@/platform/data-saver'
import { whenIdle } from '@/platform/idle'
import { defineLazyPart } from '@/platform/load-failure/lazyPart'

const loadEditor = async () =>
  (await import('@/apps/mail/components/ComposeMailEditor.vue')).default

export const LazyComposeMailEditor = defineLazyPart(loadEditor)

export function warmComposeEditor(): void {
  if (saveDataEnabled()) return
  whenIdle(() => void loadEditor().catch(() => {}))
}
