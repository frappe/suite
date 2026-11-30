import { generateJSON, getSchema } from '@tiptap/core'
import { DOMSerializer, type Node as PMNode } from '@tiptap/pm/model'
import { Transform } from '@tiptap/pm/transform'
import {
  placeFragment,
  prosemirrorToYXmlFragment,
  ySyncPluginKey,
  yXmlFragmentToProseMirrorRootNode,
} from '@tiptap/y-tiptap'
import {
  applyUpdate,
  ContentDeleted,
  ContentEmbed,
  ContentFormat,
  ContentString,
  ContentType,
  decodeUpdateV2,
  Doc,
  encodeStateAsUpdate,
  equalSnapshots,
  Item,
  snapshot,
  XmlElement,
  XmlFragment,
  XmlText,
  type AbstractStruct,
  type AbstractType,
} from 'yjs'

import { BODY_FIELD } from '@/apps/writer/collab/field'
import {
  domInventory,
  inventory,
  NOISE_ATTRIBUTES,
  OVERLAP_SUFFIX,
  rawStyles,
  unkept,
  type Inventory,
} from '@/apps/writer/collab/inventory'
import {
  isAtomName,
  isContent,
  isHintOnlyToc,
  MEDIA,
  readLegacy,
  type LegacyBody,
  type LegacyRead,
} from '@/apps/writer/collab/legacy-read'
import {
  ANNOTATION_TAG,
  bodyUnits,
  dropCommentMarks,
  listedComments,
  markedIds,
  markOldThreads,
  oldAnnotationIds,
  oldCommentAnchors,
  oldRanges,
  rangeAnchors,
  unreadableThreads,
  wordAnchors,
  type ListedComment,
} from '@/apps/writer/collab/old-comments'
import {
  convertOldMedia,
  isFloatDropped,
  isOldLayout,
  isOldMediaMappable,
  oldLayout,
  readSiteVideoFrames,
} from '@/apps/writer/collab/old-media'
import {
  breaksStyle,
  DRIVE_INK,
  dropEmptyFonts,
  dropUnclosedFonts,
  mapOldCellStyles,
  mapOldColours,
  moveSpanHighlights,
  readHtmlCellStyles,
  readOldHighlights,
  readOldTextColours,
  repairHtmlCellSpans,
  repairOldCellSpans,
} from '@/apps/writer/collab/old-styles'
import { readOldThreads, type OldComment } from '@/apps/writer/collab/old-threads'
import { placeThread } from '@/apps/writer/collab/places'
import { writerRender } from '@/apps/writer/collab/render'
import { tabEditor } from '@/apps/writer/collab/tab-editor'
import { DRIVE_HEADING_LINE_HEIGHT, INDENTED_BLOCKS } from '@/apps/writer/extensions/block-layout'
import { renderedIds } from '@/apps/writer/extensions/heading-anchors'
import { writerSchema } from '@/apps/writer/schema'
import { isSameColour } from '@/apps/writer/utils/css-colour'

const extensions = writerSchema()
const schema = getSchema(extensions)
const LINK_ATTRIBUTES = new Set(['href', 'target', 'rel'])

export type Dropped =
  | { kind: 'toc-hint' }
  | { kind: 'empty'; name: string }
  | { kind: 'pending'; text: string; parts: string[] }
  | { kind: 'comment-copy'; id: string; text: string }
  | { kind: 'comment-deleted'; id: string }
  | { kind: 'empty-yjs' }
  | { kind: 'noise'; name: string }
  | { kind: 'table-span'; count: number }
  | { kind: 'old-annotations'; ids: string[] }
  | { kind: 'empty-link'; count: number }
  | { kind: 'cell-height'; count: number }

export interface OldThread {
  key: string
  anchor: string
  comments: OldComment[]
}

export type Converted =
  | {
      kind: 'converted'
      state: Uint8Array
      html: string
      dropped: Dropped[]
      from: 'yjs' | 'html'
      anchors: Record<string, string>
      threads: OldThread[]
    }
  | { kind: 'failed'; reason: 'too_large' | 'check' | 'unreadable-yjs' }

function insertedString(struct: AbstractStruct) {
  if (struct instanceof Item && struct.content instanceof ContentString) {
    return struct.content.str
  }

  return ''
}

function nameOf(type: AbstractType<unknown>) {
  if (type instanceof XmlElement) {
    return type.nodeName
  }

  return 'text'
}

function pendingPart(struct: AbstractStruct) {
  if (!(struct instanceof Item)) {
    return []
  }

  const { content } = struct
  if (content instanceof ContentType) {
    return [nameOf(content.type)]
  }

  if (content instanceof ContentFormat && content.value !== null) {
    return [`format ${content.key}`]
  }

  if (content instanceof ContentEmbed) {
    return ['embed']
  }

  const isTextOrNone = [ContentString, ContentDeleted, ContentFormat].some(
    (kind) => content instanceof kind,
  )
  if (isTextOrNone) {
    return []
  }

  return ['other']
}

function pendingDrop(doc: Doc): Dropped[] {
  const pending = doc.store.pendingStructs
  if (!pending) {
    return []
  }

  const { structs } = decodeUpdateV2(pending.update)
  const text = structs.map(insertedString).join('')
  const parts = [...new Set(structs.flatMap(pendingPart))]
  if (!text && !parts.length) {
    return []
  }

  return [{ kind: 'pending', text, parts }]
}

function holdsContent(part: AbstractType<unknown>) {
  if (isContent(part)) {
    return true
  }

  return part instanceof XmlElement && !part.createTreeWalker(isContent).next().done
}

function isDroppable(part: AbstractType<unknown>) {
  return isHintOnlyToc(part) || !holdsContent(part)
}

function droppedPart(part: AbstractType<unknown>): Dropped {
  if (isHintOnlyToc(part)) {
    return { kind: 'toc-hint' }
  }

  return { kind: 'empty', name: nameOf(part) }
}

function withHeadingIds(node: PMNode) {
  const nextRenderedId = renderedIds()
  const transform = new Transform(node)
  node.descendants((child, pos) => {
    const isBare =
      child.type.name === 'heading' && !!child.textContent && !child.attrs['data-toc-id']
    if (isBare) {
      transform.setNodeAttribute(pos, 'data-toc-id', nextRenderedId(child.textContent))
    }
  })
  return transform.doc
}

function mediaSources(body: XmlFragment) {
  const media = [
    ...body.createTreeWalker((type) => type instanceof XmlElement && MEDIA.has(type.nodeName)),
  ].filter((node) => node instanceof XmlElement)
  return JSON.stringify(media.map((element) => element.getAttribute('src')))
}

const INDENTED = new Set(INDENTED_BLOCKS)

function elementsOf(body: XmlFragment) {
  return [...body.createTreeWalker((type) => type instanceof XmlElement)].filter(
    (node) => node instanceof XmlElement,
  )
}

function dropDriveDefaults(body: XmlFragment) {
  for (const element of elementsOf(body)) {
    const indent: unknown = element.getAttribute('indent')
    if (INDENTED.has(element.nodeName) && indent === 0) {
      element.removeAttribute('indent')
    }

    const lineHeight = element.getAttribute('lineHeight')
    if (element.nodeName === 'heading' && lineHeight === DRIVE_HEADING_LINE_HEIGHT) {
      element.removeAttribute('lineHeight')
    }
  }
}

function readTrueRuns(text: XmlText) {
  let at = 0
  interface FormattingRun {
    insert: unknown
    attributes?: Record<string, unknown>
  }
  const runs: FormattingRun[] = text.toDelta()
  for (const { insert, attributes = {} } of runs) {
    let length = 1
    if (typeof insert === 'string') {
      length = insert.length
    }

    const trueMarks = Object.keys(attributes).filter(
      (key) =>
        attributes[key] === true &&
        Object.hasOwn(schema.marks, key) &&
        !Object.keys(schema.marks[key].spec.attrs ?? {}).length,
    )
    if (trueMarks.length) {
      text.format(at, length, Object.fromEntries(trueMarks.map((key) => [key, {}])))
    }

    at += length
  }
}

function readTrueMarks(body: XmlFragment) {
  const texts = [...body.createTreeWalker((type) => type instanceof XmlText)].filter(
    (node) => node instanceof XmlText,
  )
  for (const text of texts) {
    readTrueRuns(text)
  }
}

function hasWholeIndents(body: XmlFragment) {
  return elementsOf(body).every((element) => {
    const indent: unknown = element.getAttribute('indent')
    return indent == null || Number.isInteger(indent)
  })
}

function dropUploadIds(body: XmlFragment): Dropped[] {
  const marked = [
    ...body.createTreeWalker(
      (type) =>
        type instanceof XmlElement &&
        MEDIA.has(type.nodeName) &&
        type.getAttribute('uploadId') != null,
    ),
  ].filter((node) => node instanceof XmlElement)
  for (const element of marked) {
    element.removeAttribute('uploadId')
  }

  if (!marked.length) {
    return []
  }

  return [{ kind: 'noise', name: 'uploadId' }]
}

const UNDRAWN_MENTION_KEYS = ['author', 'type']

function dropMentionData(body: XmlFragment): Dropped[] {
  const mentions = elementsOf(body).filter(({ nodeName }) => nodeName === 'mention')
  const dropped: Dropped[] = []
  for (const name of UNDRAWN_MENTION_KEYS) {
    const held = mentions.filter((mention) => mention.getAttribute(name) != null)
    for (const mention of held) {
      mention.removeAttribute(name)
    }

    if (held.length) {
      dropped.push({ kind: 'noise', name })
    }
  }

  return dropped
}

function isDeclaredAtomKey(name: string, key: string) {
  const declared = schema.nodes[name].spec.attrs ?? {}
  return Object.hasOwn(declared, key) || key.replace(OVERLAP_SUFFIX, '') in schema.marks
}

function hasDeclaredAtomKeys(body: XmlFragment) {
  return elementsOf(body)
    .filter(({ nodeName }) => isAtomName(nodeName))
    .every((atom) =>
      Object.entries(atom.getAttributes()).every(
        ([key, value]) => value == null || isDeclaredAtomKey(atom.nodeName, key),
      ),
    )
}

function droppedFloats(body: XmlFragment): Dropped[] {
  if (!isFloatDropped(body)) {
    return []
  }

  return [{ kind: 'noise', name: 'dataFloat' }]
}

function droppedCount(kind: 'empty-link' | 'cell-height', count: number): Dropped[] {
  if (!count) {
    return []
  }

  return [{ kind, count }]
}

function droppedAnnotations(ids: string[] | null): Dropped[] {
  if (!ids?.length) {
    return []
  }

  return [{ kind: 'old-annotations', ids }]
}

function fromYjs(old: Doc) {
  const body = old.getXmlFragment(BODY_FIELD)
  const threads = markOldThreads(body, schema)
  const annotations = oldAnnotationIds(old, schema)
  const hasUnreadableThreads = !threads || !annotations || unreadableThreads(old).length > 0
  readSiteVideoFrames(body)
  const media = mediaSources(body)
  const isOldMediaKept = isOldMediaMappable(body)
  const floats = droppedFloats(body)
  convertOldMedia(body)
  dropDriveDefaults(body)
  readTrueMarks(body)
  const isIndentKept = hasWholeIndents(body)
  const uploadIds = dropUploadIds(body)
  const mentionData = dropMentionData(body)
  const isAtomDeclared = hasDeclaredAtomKeys(body)
  const isColourMapped = mapOldColours(body)
  const isCellStyleMapped = mapOldCellStyles(body)
  const repairedSpans = repairOldCellSpans(body)
  const { node, hidden, lost } = placeFragment(body, schema)
  const isMediaKept = mediaSources(body) === media
  const setAside = [...hidden, ...lost.filter(isDroppable)]
  const source = inventory(body, new Set(setAside))
  return {
    node,
    dropped: [
      ...setAside.map(droppedPart),
      ...pendingDrop(old),
      ...droppedAnnotations(annotations),
    ],
    hasUnreadableThreads,
    threads: threads?.threads ?? [],
    check: (fresh: XmlFragment): Dropped[] | null => {
      const isKept =
        lost.every(isDroppable) &&
        isColourMapped &&
        isCellStyleMapped &&
        isAtomDeclared &&
        isIndentKept &&
        isMediaKept &&
        isOldMediaKept &&
        !unkept(source, inventory(fresh)).length
      if (!isKept) {
        return null
      }

      return [
        ...uploadIds,
        ...floats,
        ...mentionData,
        ...droppedImages(threads),
        ...droppedSpans(repairedSpans),
      ]
    },
  }
}

function placeRanges(old: Doc, comments: ListedComment[]) {
  const body = old.getXmlFragment(BODY_FIELD)
  const marked = markedIds(body, schema)
  const listed = comments.filter(({ id }) => !marked.has(id))
  if (!listed.length) {
    return { marked, placeListed: () => ({ anchors: {}, deleted: [] }) }
  }

  const units = bodyUnits(body, schema)
  const ranges = oldRanges(old, units, listed)
  function placeListed(fresh: XmlFragment) {
    const freshUnits = bodyUnits(fresh, schema)
    const anchors =
      ranges && rangeAnchors(fresh, schema, { old: units, fresh: freshUnits }, ranges.ranges)
    return anchors && { anchors, deleted: ranges.deleted }
  }

  return { marked, placeListed }
}

const atomRules = Object.values(schema.nodes)
  .filter((type) => isAtomName(type.name))
  .flatMap((type) => (type.spec.parseDOM ?? []).map((rule) => ({ rule, name: type.name })))

function atomNameOf(element: Element) {
  const found = atomRules.find(
    ({ rule }) =>
      element instanceof HTMLElement &&
      element.matches(rule.tag) &&
      rule.getAttrs?.(element) !== false,
  )
  return found?.name
}

function hasColouredAncestor(element: HTMLElement) {
  let parent = element.parentElement
  while (parent) {
    const color = parent.style.getPropertyValue('color')
    if (color && color !== 'inherit') {
      return true
    }

    parent = parent.parentElement
  }

  return false
}

const DRIVE_PAGE_BREAK_ID = 'page-break-div'
const DRIVE_PAGE_BREAK_STYLE =
  'page-break-after: always; border: 2px dashed lightgray; margin: 25px 0px;'

function dropDriveHtmlDefaults(body: HTMLElement) {
  for (const block of body.querySelectorAll<HTMLElement>('p, h1, h2, h3, h4, h5, h6')) {
    if (block.style.getPropertyValue('margin-left') === '0px') {
      block.style.removeProperty('margin-left')
    }

    if (block.style.getPropertyValue('text-align') === 'start') {
      block.style.removeProperty('text-align')
    }
  }

  for (const heading of body.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6')) {
    if (heading.style.getPropertyValue('line-height') === DRIVE_HEADING_LINE_HEIGHT) {
      heading.style.removeProperty('line-height')
    }
  }

  for (const element of body.querySelectorAll<HTMLElement>('[style]')) {
    if (element.style.getPropertyValue('color') === DRIVE_INK && !hasColouredAncestor(element)) {
      element.style.removeProperty('color')
    }
  }

  for (const mark of body.querySelectorAll<HTMLElement>('mark[data-color]')) {
    const background = mark.style.getPropertyValue('background-color')
    if (background && isSameColour(background, mark.getAttribute('data-color') ?? '')) {
      mark.removeAttribute('data-color')
    }
  }

  for (const source of body.querySelectorAll('video > source')) {
    if (source.getAttribute('src') === source.parentElement?.getAttribute('src')) {
      source.remove()
    }
  }

  for (const pageBreak of body.querySelectorAll('div[data-page-break="true"]')) {
    const isDrives =
      pageBreak.id === DRIVE_PAGE_BREAK_ID &&
      pageBreak.getAttribute('style') === DRIVE_PAGE_BREAK_STYLE
    if (isDrives) {
      pageBreak.removeAttribute('id')
      pageBreak.removeAttribute('style')
    }
  }
}

const UNNAMED = ':not([data-align]):not([data-float])'
const OLD_MEDIA = `img[media-type="img"]${UNNAMED}, video[media-type="video"]${UNNAMED}`

function mapOldMedia(body: HTMLElement) {
  const olds = [...body.querySelectorAll(OLD_MEDIA)].filter((old) =>
    isOldLayout(old.getAttribute('dataalign'), old.getAttribute('datafloat')),
  )
  for (const old of olds) {
    const { align, float } = oldLayout(old.getAttribute('dataalign'), old.getAttribute('datafloat'))
    old.setAttribute('data-align', align)
    if (float) {
      old.setAttribute('data-float', float)
    }

    for (const name of ['media-type', 'dataalign', 'datafloat']) {
      old.removeAttribute(name)
    }
  }

  return olds.length > 0
}

function droppedHtmlFloats(body: HTMLElement) {
  const olds = [...body.querySelectorAll(OLD_MEDIA)]
  if (!olds.some((old) => old.hasAttribute('dataalign') && old.hasAttribute('datafloat'))) {
    return []
  }

  return ['datafloat']
}

function dropEmptyLinks(body: HTMLElement) {
  const links = [...body.querySelectorAll('a[href=""]')].filter((link) =>
    [...link.attributes].every(({ name }) => LINK_ATTRIBUTES.has(name)),
  )
  for (const link of links) {
    link.replaceWith(...link.childNodes)
  }

  return links.length
}

function readableHtml(body: HTMLElement, html: string, isRewritten: boolean) {
  const reads = [readOldTextColours(body), readOldHighlights(body), dropEmptyFonts(body)]
  const isMapped = mapOldMedia(body)
  const readable = body.cloneNode(true)
  if (!(readable instanceof HTMLElement))
    throw new Error('Readable body clone must be an HTML element')
  const isMoved = moveSpanHighlights(readable)
  if (!reads.includes(true) && !isMoved && !isMapped && !isRewritten) {
    return html
  }

  return readable.innerHTML
}

const UPLOAD_MARKS = ['uploadid', 'error']

function dropUploadMarks(body: HTMLElement) {
  const media = [...body.querySelectorAll('img, video')]
  const names = UPLOAD_MARKS.filter((name) => media.some((element) => element.hasAttribute(name)))
  for (const element of media) {
    for (const name of names) {
      element.removeAttribute(name)
    }
  }

  return names
}

const DRIVE_MENTION_TYPES = ['User', 'User Group']

function readOldMentions(body: HTMLElement) {
  const mentions = [...body.querySelectorAll('span.mention[data-type][data-id]')].filter(
    (element) => DRIVE_MENTION_TYPES.includes(element.getAttribute('data-type')!),
  )
  for (const mention of mentions) {
    mention.setAttribute('data-type', 'mention')
  }

  if (!mentions.length) {
    return []
  }

  return ['type']
}

function dropMentionAuthors(body: HTMLElement) {
  const mentions = [...body.querySelectorAll('[data-author]')].filter(
    (element) => atomNameOf(element) === 'mention',
  )
  for (const mention of mentions) {
    mention.removeAttribute('data-author')
  }

  if (!mentions.length) {
    return []
  }

  return ['author']
}

const DRIVE_CLASSES = new Map<string, string[]>(
  Object.entries({
    li: ['prose-list-item', 'my-task-item'],
    p: ['legacy', 'not-prose', 'legacy-p'],
    ...Object.fromEntries(
      ['h1', 'h2', 'h3', 'h4'].map((tag) => [tag, ['not-prose', 'not-prose leading-7', 'legacy']]),
    ),
    h5: ['legacy'],
    ul: ['not-prose'],
    ol: ['not-prose'],
    blockquote: ['prose-quoteless text-black border-l-2 pl-2 border-gray-400 text-[0.9em]'],
    pre: [
      'not-prose my-5 px-4 py-2 text-[0.9em] font-mono text-black bg-gray-50 rounded border border-gray-300 overflow-x-auto',
      'not-prose my-5 px-4 pt-4 pb-2 text-[0.9em] font-mono text-black bg-gray-50 rounded border border-gray-300 overflow-x-scroll',
    ],
    code: ['not-prose px-px font-mono bg-gray-50 text-[0.85em] rounded-sm border border-gray-300'],
    span: ['cursor-pointer annotation'],
  }),
)

function isDriveClass(element: Element) {
  const tokens = [...element.classList].sort().join(' ')
  return (DRIVE_CLASSES.get(element.localName) ?? []).some(
    (classes) => classes.split(' ').sort().join(' ') === tokens,
  )
}

function dropDriveClasses(body: HTMLElement) {
  const elements = [...body.querySelectorAll('[class]')].filter(isDriveClass)
  for (const element of elements) {
    element.removeAttribute('class')
  }

  if (!elements.length) {
    return []
  }

  return ['class']
}

function markedHtmlIds(body: HTMLElement) {
  const ids = [...body.querySelectorAll('[data-comment-id]')].map((element) =>
    element.getAttribute('data-comment-id')!,
  )
  return new Set(ids.filter((id) => id.trim()))
}

function markHtmlThreads(body: HTMLElement) {
  const spans = [...body.querySelectorAll('span[data-comment]')]
  const texts = spans.map((span) => span.getAttribute('data-comment')!)
  const threads = readOldThreads(texts)
  if (!threads || spans.some((span) => span.hasAttribute('data-comment-id'))) {
    return null
  }

  for (const [index, span] of spans.entries()) {
    span.setAttribute('data-comment-id', threads.keyOf.get(texts[index])!)
    span.removeAttribute('data-comment')
  }

  return threads
}

function droppedImages(threads: ReturnType<typeof readOldThreads>): Dropped[] {
  if (!threads?.hasImages) {
    return []
  }

  return [{ kind: 'noise', name: 'userImage' }]
}

function drawn(fresh: XmlFragment) {
  const { content } = yXmlFragmentToProseMirrorRootNode(fresh, schema)
  return DOMSerializer.fromSchema(schema).serializeFragment(content)
}

function valuesOf(root: ParentNode, name: string) {
  return [...root.querySelectorAll(`[${name}]`)].map((element) => element.getAttribute(name))
}

function droppedNoise(source: ParentNode, result: ParentNode) {
  return NOISE_ATTRIBUTES.filter((name) => {
    const drawnValues = new Set(valuesOf(result, name))
    return valuesOf(source, name).some((value) => !drawnValues.has(value))
  })
}

function fromHtml(html: string) {
  const { body } = new DOMParser().parseFromString(html, 'text/html')
  const marked = markedHtmlIds(body)
  const threads = markHtmlThreads(body)
  const hasUnreadableThreads = !threads || !!body.querySelector(ANNOTATION_TAG)
  const isFontRead = dropUnclosedFonts(body)
  const mentionTypes = readOldMentions(body)
  const repairedSpans = repairHtmlCellSpans(body)
  const emptyLinks = dropEmptyLinks(body)
  const raw = rawStyles(body)
  const floats = droppedHtmlFloats(body)
  const cells = readHtmlCellStyles(body)
  const isRewritten =
    cells.isRead ||
    !!threads?.threads.length ||
    isFontRead ||
    mentionTypes.length > 0 ||
    repairedSpans > 0 ||
    emptyLinks > 0
  const node = schema.nodeFromJSON(generateJSON(readableHtml(body, html, isRewritten), extensions))
  const uploadMarks = dropUploadMarks(body)
  const mentionAuthors = dropMentionAuthors(body)
  const driveClasses = dropDriveClasses(body)
  dropDriveHtmlDefaults(body)
  const source = domInventory(body, atomNameOf)
  const dropped: Dropped[] = []
  return {
    node,
    dropped,
    hasUnreadableThreads,
    threads: threads?.threads ?? [],
    marked,
    check: (fresh: XmlFragment): Dropped[] | null => {
      const result = drawn(fresh)
      if (!raw.isKept || unkept(source, domInventory(result, atomNameOf)).length) {
        return null
      }

      const names = [
        ...raw.noise,
        ...uploadMarks,
        ...mentionTypes,
        ...mentionAuthors,
        ...driveClasses,
        ...floats,
        ...droppedNoise(body, result),
      ]
      return [
        ...names.map((name): Dropped => ({ kind: 'noise', name })),
        ...droppedImages(threads),
        ...droppedSpans(repairedSpans),
        ...droppedCount('empty-link', emptyLinks),
        ...droppedCount('cell-height', cells.heights),
      ]
    },
  }
}

function fromHtmlOverYjs(old: Doc, html: string) {
  const parsed = fromHtml(html)
  return {
    ...parsed,
    dropped: [{ kind: 'empty-yjs' } as const, ...pendingDrop(old)],
    hasUnreadableThreads:
      parsed.hasUnreadableThreads ||
      !oldAnnotationIds(old, schema) ||
      unreadableThreads(old).length > 0,
  }
}

function isNotComment([key]: [string, unknown]) {
  return key !== 'comment'
}

function withoutComments({ characters, elements }: Inventory): Inventory {
  return {
    characters: characters.map((character) => ({
      ...character,
      entries: character.entries.filter(isNotComment),
    })),
    elements: elements.map((piece) => ({ ...piece, entries: piece.entries.filter(isNotComment) })),
  }
}

function moveComments(body: XmlFragment) {
  const { anchors, copies } = oldCommentAnchors(body, schema)
  const marked = withoutComments(inventory(body))
  const ids = dropCommentMarks(body, schema)
  const left = inventory(body)
  const isMoved =
    ids.every((id) => Object.hasOwn(anchors, id)) &&
    !unkept(marked, left).length &&
    !unkept(left, marked).length
  const dropped = copies.map(({ id, text }): Dropped => ({ kind: 'comment-copy', id, text }))
  return { isMoved, anchors, dropped }
}

function withWordAnchors(parsed: ReturnType<typeof fromHtml>, comments: ListedComment[]) {
  const listed = comments.filter(({ id }) => !parsed.marked.has(id))
  return {
    ...parsed,
    placeListed: (fresh: XmlFragment) => wordAnchors(fresh, schema, listed),
    from: 'html' as const,
  }
}

function read(choice: Exclude<LegacyRead, { case: 'unreadable-yjs' }>, comments: ListedComment[]) {
  if (choice.case === 'yjs') {
    const listed = placeRanges(choice.old, comments)
    return { ...fromYjs(choice.old), ...listed, from: 'yjs' as const }
  }

  if (choice.case === 'empty-yjs') {
    return withWordAnchors(fromHtmlOverYjs(choice.old, choice.html), comments)
  }

  return withWordAnchors(fromHtml(choice.html), comments)
}

type ReadComments = Pick<ReturnType<typeof read>, 'threads' | 'marked' | 'placeListed'>

function droppedSpans(count: number): Dropped[] {
  if (!count) {
    return []
  }

  return [{ kind: 'table-span', count }]
}

function deletedComment(id: string): Dropped {
  return { kind: 'comment-deleted', id }
}

function placeComments(body: XmlFragment, listed: ListedComment[], comments: ReadComments) {
  const { threads, marked, placeListed } = comments
  const moved = moveComments(body)
  const keys = new Set(threads.map(({ key }) => key))
  const isKeyed =
    [...keys].every((key) => Object.hasOwn(moved.anchors, key)) &&
    !listed.some(({ id }) => keys.has(id))
  const placed = moved.isMoved && isKeyed && placeListed(body)
  if (!placed) {
    return null
  }

  const deleted = [...marked].filter((id) => !Object.hasOwn(moved.anchors, id))
  const records = [...deleted, ...placed.deleted].map(deletedComment)
  const marks = Object.entries(moved.anchors).filter(([id]) => !keys.has(id))
  return {
    anchors: { ...Object.fromEntries(marks), ...placed.anchors },
    threads: threads.map((thread) => ({ ...thread, anchor: moved.anchors[thread.key] })),
    dropped: [...moved.dropped, ...records],
  }
}

function freshBody(node: PMNode) {
  const fresh = new Doc()
  prosemirrorToYXmlFragment(withHeadingIds(node), fresh.getXmlFragment(BODY_FIELD))
  return fresh
}

function checkedBody(
  choice: Exclude<LegacyRead, { case: 'unreadable-yjs' }>,
  listed: ListedComment[],
) {
  const { node, dropped, hasUnreadableThreads, check, from, ...comments } = read(choice, listed)
  if (hasUnreadableThreads) {
    return null
  }

  const fresh = freshBody(node)
  const body = fresh.getXmlFragment(BODY_FIELD)
  const noise = check(body)
  if (!noise || breaksStyle(body)) {
    return null
  }

  const placed = placeComments(body, listed, comments)
  if (!placed) {
    return null
  }

  return { fresh, from, ...placed, dropped: [...dropped, ...noise, ...placed.dropped] }
}

function opensAsTab(state: Uint8Array, anchors: string[]) {
  const doc = new Doc()
  applyUpdate(doc, state)
  const before = snapshot(doc)
  const editor = tabEditor(doc)
  try {
    editor.view.dispatch(editor.state.tr)
    return (
      equalSnapshots(before, snapshot(doc)) &&
      ySyncPluginKey.getState(editor.state)?.binding?.isFrozen === false &&
      anchors.every((anchor) => placeThread(editor.state, anchor).kind === 'text')
    )
  } finally {
    editor.destroy()
  }
}

export function convertLegacy(legacy: LegacyBody, maxState: number): Converted {
  let checked: ReturnType<typeof checkedBody>
  try {
    const choice = readLegacy(legacy)
    if (choice.case === 'unreadable-yjs') {
      return { kind: 'failed', reason: choice.case }
    }

    const listed = listedComments(legacy.ycomments)
    checked = listed && checkedBody(choice, listed)
  } catch {
    checked = null
  }

  if (!checked) {
    return { kind: 'failed', reason: 'check' }
  }

  const state = encodeStateAsUpdate(checked.fresh)
  if (state.byteLength > maxState) {
    return { kind: 'failed', reason: 'too_large' }
  }

  const { dropped, from, anchors, threads } = checked
  let isOpenedAsIs = false
  try {
    isOpenedAsIs = opensAsTab(state, [
      ...Object.values(anchors),
      ...threads.map(({ anchor }) => anchor),
    ])
  } catch {
    isOpenedAsIs = false
  }

  if (!isOpenedAsIs) {
    return { kind: 'failed', reason: 'check' }
  }

  const converted = new Doc()
  applyUpdate(converted, state)
  const { html } = writerRender(converted)
  return { kind: 'converted', state, html, dropped, from, anchors, threads }
}
