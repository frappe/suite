import { Extension, type Editor, type JSONContent } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import type { InjectionKey } from 'vue'

import { translate as __ } from '@/platform/translation/translate'

export type PickDriveFile = () => Promise<JSONContent | undefined>

export type DriveFileUrl = (node: string) => Promise<string>

export const DRIVE_FILE_URL: InjectionKey<DriveFileUrl> = Symbol('writer drive file url')

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    driveFiles: {
      insertFromDrive: () => ReturnType
    }
  }
}

const CONTENT_URL = /^\/api\/suite\/drive\/nodes\/([^/?#]+)\/content(?:[?#]|$)/
const MEDIA_ELEMENTS = 'img, video'

export function driveFileNodeId(src: string | null): string | null {
  const encoded = src?.match(CONTENT_URL)?.[1]
  if (!encoded) return null
  try {
    return decodeURIComponent(encoded)
  } catch {
    return null
  }
}

function insertDriveFile(editor: Editor, content: JSONContent): boolean {
  const link = content.marks?.[0]
  if (link && !editor.state.selection.empty)
    return editor
      .chain()
      .focus()
      .setLink({ href: String(link.attrs?.href) })
      .run()
  return editor.chain().focus().insertContent(content).run()
}

export const DriveFiles = Extension.create<{
  pickFile: PickDriveFile | null
  fileUrl: DriveFileUrl | null
}>({
  name: 'driveFiles',

  addOptions() {
    return { pickFile: null, fileUrl: null }
  },

  addCommands() {
    return {
      insertFromDrive:
        () =>
        ({ editor, dispatch }) => {
          const pickFile = this.options.pickFile
          if (!pickFile) return false
          if (dispatch)
            void pickFile().then((content) => content && insertDriveFile(editor, content))
          return true
        },
    }
  },

  addProseMirrorPlugins() {
    const fileUrl = this.options.fileUrl
    return [
      new Plugin({
        key: new PluginKey('driveFiles'),
        view: (view) => {
          const display = new DriveFileDisplay(view.dom, fileUrl)
          return { destroy: () => display.destroy() }
        },
      }),
    ]
  },
})

interface SignedFile {
  node: string
  src: string
  loaded: boolean
  resumeAt: number | null
}

type MediaElement = HTMLImageElement | HTMLVideoElement

class DriveFileDisplay {
  private readonly signed = new WeakMap<Element, SignedFile>()
  private readonly signing = new WeakSet<Element>()
  private destroyed = false

  constructor(
    private readonly root: HTMLElement,
    private readonly fileUrl: DriveFileUrl | null,
  ) {
    root.addEventListener('error', this.onError, true)
    root.addEventListener('load', this.onLoad, true)
    root.addEventListener('loadeddata', this.onLoad, true)
    for (const element of root.querySelectorAll(MEDIA_ELEMENTS))
      if (isMedia(element) && hasFailed(element)) void this.failed(element)
  }

  destroy(): void {
    this.destroyed = true
    this.root.removeEventListener('error', this.onError, true)
    this.root.removeEventListener('load', this.onLoad, true)
    this.root.removeEventListener('loadeddata', this.onLoad, true)
  }

  private readonly onError = (event: Event): void => {
    if (isMedia(event.target)) void this.failed(event.target)
  }

  private readonly onLoad = (event: Event): void => {
    const element = event.target
    if (!isMedia(element)) return
    const shown = this.signed.get(element)
    if (!shown || element.getAttribute('src') !== shown.src) return
    shown.loaded = true
    if (shown.resumeAt !== null && element instanceof HTMLVideoElement)
      element.currentTime = shown.resumeAt
    shown.resumeAt = null
  }

  private async failed(element: MediaElement): Promise<void> {
    if (this.signing.has(element)) return
    const src = element.getAttribute('src')
    const shown = this.signed.get(element)
    const expired = shown !== undefined && src === shown.src
    const node = expired ? shown.node : driveFileNodeId(src)
    if (!node) return
    if (!this.fileUrl || (expired && !shown.loaded)) return showUnavailable(element)
    const resumeAt = expired && element instanceof HTMLVideoElement ? element.currentTime : null
    this.signing.add(element)
    const url = await this.fileUrl(node).catch(() => null)
    this.signing.delete(element)
    if (this.destroyed || element.getAttribute('src') !== src) return
    if (!url) return showUnavailable(element)
    this.signed.set(element, { node, src: url, loaded: false, resumeAt })
    element.setAttribute('src', url)
  }
}

function isMedia(target: EventTarget | null): target is MediaElement {
  return target instanceof HTMLImageElement || target instanceof HTMLVideoElement
}

function hasFailed(element: MediaElement): boolean {
  if (element instanceof HTMLImageElement) return element.complete && !element.naturalWidth
  return element.error !== null
}

function showUnavailable(element: MediaElement): void {
  element.setAttribute('data-media-state', 'unavailable')
  const placeholder = unavailablePicture(element)
  if (element instanceof HTMLImageElement) {
    element.src = placeholder
    return
  }
  element.removeAttribute('src')
  element.controls = false
  element.poster = placeholder
}

function unavailablePicture(element: Element): string {
  const style = getComputedStyle(element)
  const fill = style.getPropertyValue('--surface-gray-2').trim() || '#f3f3f3'
  const ink = style.getPropertyValue('--ink-gray-5').trim() || '#7c7c7c'
  const note = escapeXml(__('This Drive file is not available to you'))
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%">` +
    `<rect width="100%" height="100%" fill="${fill}"/>` +
    `<text x="50%" y="50%" fill="${ink}" font-family="system-ui, sans-serif" font-size="14" ` +
    `text-anchor="middle" dominant-baseline="middle">${note}</text></svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

function escapeXml(text: string): string {
  return text.replace(/[<>&"]/g, (char) => `&#${char.charCodeAt(0)};`)
}
