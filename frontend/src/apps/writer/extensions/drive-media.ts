import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { effectScope, watch, type EffectScope, type InjectionKey } from 'vue'

import type { MediaHandle } from '@/apps/drive'

export type DocumentMedia = (id: string) => MediaHandle

export const DOCUMENT_MEDIA: InjectionKey<DocumentMedia> = Symbol('writer document media')

const MEDIA_ID = '[A-Za-z0-9_-]{1,140}'
const EMBED_URL = new RegExp(`(?:suite\\.)?writer\\.api\\.embed\\.get\\?id=(${MEDIA_ID})`)
const DRIVE_EMBED_URL = new RegExp(
  `(?:suite\\.)?drive\\.api\\.embed\\.get_file_content\\?[^"'<>\\s]*?\\bembed_name=(${MEDIA_ID})`,
)
const BARE_ID = new RegExp(`^${MEDIA_ID}$`)
const MEDIA_ELEMENTS = 'img, video'

export function mediaNodeId(src: string | null, dataNode?: string | null): string | null {
  if (dataNode && BARE_ID.test(dataNode)) return dataNode
  return src?.match(EMBED_URL)?.[1] ?? src?.match(DRIVE_EMBED_URL)?.[1] ?? null
}

export const DriveMedia = Extension.create<{ media: DocumentMedia | null }>({
  name: 'driveMedia',

  addOptions() {
    return { media: null }
  },

  addProseMirrorPlugins() {
    const media = this.options.media
    if (!media) return []
    return [
      new Plugin({
        key: new PluginKey('driveMedia'),
        view: (view) => {
          const display = new MediaDisplay(view.dom, media)
          return { destroy: () => display.destroy() }
        },
      }),
    ]
  },
})

interface FollowedMedia {
  applied: string | null
  /** The newest address of a picture that still shows the one before it. */
  waiting: string | null
  bytes: string | null
  stop: () => void
}

class MediaDisplay {
  private readonly scope: EffectScope = effectScope(true)
  private readonly shown = new WeakMap<Element, FollowedMedia>()
  private readonly observer: MutationObserver

  constructor(
    private readonly root: HTMLElement,
    private readonly media: DocumentMedia,
  ) {
    this.observer = new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === 'attributes' && record.target instanceof Element)
          this.follow(record.target)
        else for (const node of record.addedNodes) this.scan(node)
      }
    })
    this.observer.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['src', 'data-node'],
    })
    root.addEventListener('error', this.reload, true)
    this.scan(root)
  }

  destroy(): void {
    this.root.removeEventListener('error', this.reload, true)
    this.observer.disconnect()
    this.scope.stop()
  }

  private readonly reload = (event: Event): void => {
    if (!(event.target instanceof Element)) return
    const failed = this.shown.get(event.target)
    if (!failed?.waiting) return
    failed.applied = failed.waiting
    failed.waiting = null
    event.target.setAttribute('src', failed.applied)
  }

  private scan(node: Node): void {
    if (!(node instanceof Element)) return
    if (node.matches(MEDIA_ELEMENTS)) this.follow(node)
    for (const element of node.querySelectorAll(MEDIA_ELEMENTS)) this.follow(element)
  }

  private follow(element: Element): void {
    if (!element.matches(MEDIA_ELEMENTS)) return
    const src = element.getAttribute('src')
    const current = this.shown.get(element)
    if (current && current.applied !== null && src === current.applied) return
    current?.stop()
    this.shown.delete(element)
    const id = mediaNodeId(src, element.getAttribute('data-node'))
    if (!id) return

    const followed: FollowedMedia = { applied: null, waiting: null, bytes: null, stop: () => {} }
    this.shown.set(element, followed)
    this.scope.run(() => {
      const handle = this.media(id)
      followed.stop = watch(
        [handle.src, handle.status],
        ([url, status]) => {
          const shown = status === 'refused' ? '' : url
          if (shown === null) return
          if (status === 'refused') element.setAttribute('data-media-state', 'refused')
          else element.removeAttribute('data-media-state')
          followed.waiting = null
          if (element.getAttribute('src') === shown) return
          const bytes = handle.cacheKey.value
          if (status !== 'refused' && followed.bytes === bytes && isLoadedImage(element)) {
            followed.waiting = shown
            return
          }
          followed.applied = shown
          followed.bytes = bytes
          element.setAttribute('src', shown)
        },
        { immediate: true },
      )
    })
  }
}

function isLoadedImage(element: Element): boolean {
  return element instanceof HTMLImageElement && element.complete && element.naturalWidth > 0
}
