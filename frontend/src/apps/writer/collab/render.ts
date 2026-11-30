import { getHTMLFromFragment, getSchema, getText, getTextSerializersFromSchema } from '@tiptap/core'
import { yXmlFragmentToProseMirrorRootNode } from '@tiptap/y-tiptap'
import type * as yjs from 'yjs'

import { withOldMediaConverted } from '@/apps/writer/collab/old-media'
import { writerSchema } from '@/apps/writer/schema'

const schema = getSchema(writerSchema())

export function writerRender(doc: yjs.Doc) {
  const root = yXmlFragmentToProseMirrorRootNode(withOldMediaConverted(doc), schema)
  const textSerializers = getTextSerializersFromSchema(schema)
  return {
    html: getHTMLFromFragment(root.content, schema),
    text: getText(root, { blockSeparator: '\n', textSerializers }),
  }
}
