import { Extension, type Editor, type JSONContent } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'

import { translate as __ } from '@/platform/translation/translate'

export type PickDriveFile = () => Promise<JSONContent | undefined>

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    driveFiles: {
      insertFromDrive: () => ReturnType
    }
  }
}

const CONTENT_URL = /^\/api\/suite\/drive\/nodes\/[^/?#]+\/content$/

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

export const DriveFiles = Extension.create<{ pickFile: PickDriveFile | null }>({
  name: 'driveFiles',

  addOptions() {
    return { pickFile: null }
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
    return [
      new Plugin({
        key: new PluginKey('driveFiles'),
        view: (view) => {
          view.dom.addEventListener('error', showUnavailable, true)
          for (const element of view.dom.querySelectorAll('img, video'))
            if (hasFailed(element)) showUnavailable({ target: element })
          return { destroy: () => view.dom.removeEventListener('error', showUnavailable, true) }
        },
      }),
    ]
  },
})

function hasFailed(element: Element): boolean {
  if (element instanceof HTMLImageElement) return element.complete && !element.naturalWidth
  return element instanceof HTMLVideoElement && element.error !== null
}

function showUnavailable(event: Pick<Event, 'target'>): void {
  const element = event.target
  if (!(element instanceof HTMLImageElement || element instanceof HTMLVideoElement)) return
  if (!CONTENT_URL.test(element.getAttribute('src') ?? '')) return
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
