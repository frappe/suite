import { reactive, toRaw } from 'vue'
import type * as Y from 'yjs'

import { api, client } from '@/api'
import type { GetTemplatesOutputTemplate } from '@/apps/slides/client/generated'
import { drawnSlides } from '@/apps/slides/collab/drawnDeck'
import { templateList } from '@/apps/slides/stores/presentation'

const SYSTEM_TEMPLATES = new Set(['Light', 'Dark'])
const SYSTEM_TEMPLATE_FIRST_LAYOUT = 2

export function firstLayout<Layout>(template: { title: string; layouts: Layout[] }): Layout {
  const { title, layouts } = template
  const isSystem = SYSTEM_TEMPLATES.has(title) && layouts.length > SYSTEM_TEMPLATE_FIRST_LAYOUT
  return layouts[isSystem ? SYSTEM_TEMPLATE_FIRST_LAYOUT : 0]
}

type ReadSaved = (nodeId: string) => Promise<Y.Doc | null>

let readSaved: ReadSaved | null = null
const drawings = new WeakMap<GetTemplatesOutputTemplate, Promise<void>>()

const MEDIA_FRESH_MS = 10 * 60_000
const picturedNodes = new Set<string>()
const mediaReadAt = new Map<string, number>()
const mediaUrls = reactive(new Map<string, string>())

export const templateMediaUrl = (id: string) => mediaUrls.get(id) ?? ''

export function setTemplateReader(read: ReadSaved) {
  readSaved = read
  return () => {
    if (readSaved === read) {
      readSaved = null
    }
  }
}

export async function drawTemplateLayouts(names?: string[]) {
  const templates = templateList.value.filter(
    (template) => template.is_converted && (!names || names.includes(template.name)),
  )
  await Promise.all(templates.map(drawOnce))
  templates.forEach(({ node }) => readMedia(node))
}

function readMedia(node: string) {
  const isFresh = Date.now() - (mediaReadAt.get(node) ?? -Infinity) < MEDIA_FRESH_MS
  if (isFresh || !picturedNodes.has(node)) {
    return
  }

  mediaReadAt.set(node, Date.now())
  client
    .query(api.drive.nodes.media, { node })
    .then(({ media }) => {
      for (const { node: id, url } of media) {
        mediaUrls.set(id, url)
      }
    })
    .catch(() => {
      mediaReadAt.delete(node)
    })
}

function drawOnce(template: GetTemplatesOutputTemplate) {
  const read = readSaved
  if (!read) {
    return
  }

  const listed = toRaw(template)
  let drawing = drawings.get(listed)
  if (!drawing) {
    drawing = read(template.node)
      .then((doc) => {
        if (!doc) {
          drawings.delete(listed)
          return
        }

        const slides = drawnSlides(doc)
        if (slides.some(({ elements }) => elements.some(({ src, poster }) => src || poster))) {
          picturedNodes.add(template.node)
        }
        // SAFETY: a drawn slide carries a row's fields under their row names, its elements as a list
        template.layouts = withPictures(slides, template.thumbnails) as typeof template.layouts
      })
      .catch(() => {
        drawings.delete(listed)
      })
    drawings.set(listed, drawing)
  }
  return drawing
}

function withPictures<Slide extends object>(slides: Slide[], pictures: string[]) {
  const isPictured = pictures.length === slides.length
  return slides.map((slide, at) => ({ ...slide, thumbnail: isPictured ? pictures[at] : '' }))
}
