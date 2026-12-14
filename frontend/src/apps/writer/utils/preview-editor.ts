import type { EditorOptions, JSONContent } from '@tiptap/core'
import { Editor } from '@tiptap/vue-3'

import { DriveFiles, type DriveFileUrl } from '@/apps/writer/extensions/drive-files'
import { DriveMedia, type DocumentMedia } from '@/apps/writer/extensions/drive-media'
import { writerSchema } from '@/apps/writer/schema'
import { EDITOR_TEXT_CLASS } from '@/apps/writer/utils/editor-layout'

export function previewEditor(
  content: string | JSONContent,
  media: DocumentMedia | null,
  onContentError: () => void,
  driveFileUrl: DriveFileUrl | null = null,
) {
  const options: Partial<EditorOptions> = {
    extensions: [
      ...writerSchema(),
      DriveMedia.configure({ media }),
      DriveFiles.configure({ fileUrl: driveFileUrl }),
    ],
    content,
    editable: false,
    editorProps: { attributes: { class: `${EDITOR_TEXT_CLASS} max-w-none` } },
    enableContentCheck: typeof content !== 'string',
    onContentError,
  }
  return new Editor(options)
}
