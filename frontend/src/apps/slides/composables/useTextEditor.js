import { createDocument, Editor as HeadlessEditor } from '@tiptap/core'
import { EditorState, Selection, TextSelection } from '@tiptap/pm/state'
import { cellAround } from '@tiptap/pm/tables'
import { Editor } from '@tiptap/vue-3'
import { nextTick, reactive, ref, watch } from 'vue'

import { isReceivedChange } from '@/apps/slides/collab/receivedChange'
import { batchCommand, editElementCommand } from '@/apps/slides/stores/commands'
import {
  activeElement,
  activeElementIds,
  activeElements,
  findSlideElement,
  firstEditableElement,
  getInitialShapeTextContent,
  hasTextContent,
  isMultiSelection,
  measureHTMLList,
} from '@/apps/slides/stores/element'
import { getElementDiv } from '@/apps/slides/stores/elementRegistry'
import { commandHistory } from '@/apps/slides/stores/historyMeta'
import {
  askLivePush,
  bindLiveText,
  currentId,
  holdsPosition,
  isLive,
  noteTextEdited,
  noteTextReceived,
  pushLiveNow,
  unbindLiveText,
} from '@/apps/slides/stores/liveDeck'
import { currentSlide } from '@/apps/slides/stores/slide'
import { extensions, patchEmptyParagraphs } from '@/apps/slides/stores/tiptapSetup'
import { throttleToFrame } from '@/apps/slides/utils/helpers'
import { sanitizeSlideHTML } from '@/apps/slides/utils/sanitizeSlideHTML'

/** @type {import('vue').Ref<Editor | null>} */
export const activeEditor = ref(null)

const parseOptions = { preserveWhitespace: true }

let editorElement = null
let editorSlideId = null
let lastCompositionId = null
let lastRenderedWidth = null
let stopContentWatch = null

let suppressRecording = false

const measuredAutoWidth = (editor) => {
  if (editorElement?.type !== 'text' || editorElement.width) return null
  const div = getElementDiv(editorElement.id)
  if (!div || !editor?.view || !div.contains(editor.view.dom)) return null

  const width = div.offsetWidth
  return holdsPosition(editorElement.id) ? null : width
}

export const resetGrowthBaseline = async () => {
  lastRenderedWidth = null
  await nextTick()
  lastRenderedWidth = measuredAutoWidth(activeEditor.value)
}

const withRecordingSuppressed = (fn) => {
  suppressRecording = true
  try {
    return fn()
  } finally {
    suppressRecording = false
  }
}

const patchedHTML = (html) => (html ? patchEmptyParagraphs(html).updatedHTML : html)

const hasEmptyLine = (doc) => {
  let found = false
  doc.descendants((node) => {
    if (found || node.type.spec.isolating) return false
    if (node.type.name === 'paragraph') found = !node.textContent.trim()
    return !found
  })
  return found
}

let scratchEditor = null

let lastEdits = new Map()

const lastEdit = (element) => {
  const last = lastEdits.get(element.id)
  return last?.newContent === element.content ? last : null
}

const restoreDocument = (doc) => {
  const { schema, plugins } = scratchEditor.state
  scratchEditor.view.updateState(EditorState.create({ schema, plugins, doc }))
}

const parseContent = (element) => {
  scratchEditor.commands.setContent(element.content, { emitUpdate: false, parseOptions })

  const lineHeight = element.editorMetadata?.lineHeight
  if (lineHeight != null) scratchEditor.commands.setGlobalLineHeight(lineHeight)
}

const loadScratchEditor = (element) => {
  scratchEditor ??= new HeadlessEditor({ element: null, editable: false, extensions, parseOptions })

  const last = lastEdit(element)
  if (last) restoreDocument(last.doc)
  else parseContent(element)

  scratchEditor.commands.setTextSelection(0)
  return scratchEditor
}

const canGrow = (element, anchor) =>
  element.type === 'text' && !element.width && (anchor === 'center' || anchor === 'right')

const isEditorLive = () => activeEditor.value && editorElement?.id === activeElement.value?.id

const reconcileEditorContent = (html) => {
  if (!isEditorLive()) return

  const editor = activeEditor.value

  if (html == null) {
    if (activeElement.value?.type !== 'shape') return
    const seed = getInitialShapeTextContent(activeElement.value)
    withRecordingSuppressed(() =>
      editor.commands.setContent(seed, { emitUpdate: false, parseOptions }),
    )
    return
  }

  if (patchedHTML(editor.getHTML()) === html) return

  const incoming = createDocument(html, editor.schema, parseOptions)
  const { content } = editor.state.doc
  const start = content.findDiffStart(incoming.content)
  const { a: endHere, b: endThere } = start == null ? {} : content.findDiffEnd(incoming.content)

  const { from, to } = editor.state.selection
  const [carriedFrom, carriedTo] = [from, to].map((pos) => {
    if (start == null) return pos
    if (pos >= endHere) return pos + endThere - endHere
    return pos <= start ? pos : start
  })

  withRecordingSuppressed(() => {
    editor.commands.setContent(html, { emitUpdate: false, parseOptions })
    editor.commands.command(({ tr }) => {
      const { doc } = tr
      tr.setSelection(TextSelection.between(doc.resolve(carriedFrom), doc.resolve(carriedTo)))
      return true
    })
  })
}

const editorStyles = reactive({
  textAlign: null,
  lineHeight: null,
  bold: false,
  italic: false,
  strike: false,
  underline: false,
  textTransform: 'none',
  fontSize: null,
  fontFamily: null,
  color: null,
  letterSpacing: null,
  opacity: null,
  bulletList: false,
  orderedList: false,
  cellFill: null,
})

const listValues = { bulletList: 'bullet', orderedList: 'ordered' }

export const useTextEditor = () => {
  const setEditorStyles = (editor) => {
    if (!editor) return

    const activeStyles = editor.getAttributes('textStyle')
    const listType = getActiveListType(editor)

    Object.assign(editorStyles, {
      textAlign: editor.getAttributes('paragraph').textAlign || 'left',
      lineHeight: editor.getAttributes('paragraph').lineHeight || 1.5,
      bold: editor.isActive('bold'),
      italic: editor.isActive('italic'),
      strike: editor.isActive('strike'),
      underline: editor.isActive('underline'),
      bulletList: listType == 'bullet',
      orderedList: listType == 'ordered',
      textTransform: activeStyles.textTransform || 'none',
      fontSize: parseInt(activeStyles.fontSize, 10) || null,
      fontFamily: activeStyles.fontFamily || null,
      color: activeStyles.color || null,
      letterSpacing: parseInt(activeStyles.letterSpacing, 10),
      opacity: activeStyles.opacity,
      cellFill:
        editor.getAttributes('tableCell').backgroundColor ||
        editor.getAttributes('tableHeader').backgroundColor ||
        null,
    })
  }

  const updateElementContent = (editor) => {
    if (!editorElement) return
    editorElement.content = patchedHTML(editor.getHTML())
    askLivePush()
  }

  const growthAnchor = (editor) => {
    const aligns = new Set()
    editor.state.doc.descendants((node) => {
      if (node.isTextblock) aligns.add(node.attrs.textAlign || 'left')
    })
    return aligns.size === 1 ? aligns.values().next().value : 'left'
  }

  const applyGrowthShift = (editor) => {
    const width = measuredAutoWidth(editor)
    const previousWidth = lastRenderedWidth
    lastRenderedWidth = width

    if (width == null || previousWidth == null || width === previousWidth) return null

    const anchor = growthAnchor(editor)
    if (anchor !== 'center' && anchor !== 'right') return null

    const delta = width - previousWidth
    const oldValue = editorElement.left
    editorElement.left = oldValue - (anchor === 'center' ? delta / 2 : delta)
    return { oldValue, newValue: editorElement.left }
  }

  const recordContentEdit = (oldValue, transaction, leftShift) => {
    const compositionId = transaction.getMeta('composition')
    const forceCoalesce = compositionId != null && compositionId === lastCompositionId
    lastCompositionId = compositionId

    const newValue = editorElement.content
    if (!commandHistory || oldValue === newValue) return

    const contentCommand = editElementCommand({
      slideId: editorSlideId,
      elementIds: [editorElement.id],
      property: 'content',
      oldValue,
      newValue,
      coalesceKey: `content:${editorSlideId}:${editorElement.id}`,
    })

    if (editorElement.type !== 'text' || editorElement.width)
      return commandHistory.record(contentCommand, { forceCoalesce })

    const leftCommand = editElementCommand({
      slideId: editorSlideId,
      elementIds: [editorElement.id],
      property: 'left',
      oldValue: leftShift?.oldValue ?? editorElement.left,
      newValue: leftShift?.newValue ?? editorElement.left,
    })

    const command = batchCommand({
      slideId: editorSlideId,
      elementIds: [editorElement.id],
      commands: [contentCommand, leftCommand],
      coalesceKey: `content+left:${editorSlideId}:${editorElement.id}`,
    })

    commandHistory.record(command, { forceCoalesce })
  }

  const handleOnTransaction = (editor, transaction) => {
    if (lastRenderedWidth == null) lastRenderedWidth = measuredAutoWidth(editor)
    if (!transaction.docChanged) return

    if (isReceivedChange(transaction)) {
      noteTextReceived()
    }

    if (suppressRecording || !editorElement || isReceivedChange(transaction)) {
      lastRenderedWidth = measuredAutoWidth(editor)
      return setEditorStyles(editor)
    }

    noteTextEdited()

    const oldValue = patchedHTML(editorElement.content)

    updateElementContent(editor)
    const leftShift = applyGrowthShift(editor)
    setEditorStyles(editor)

    recordContentEdit(oldValue, transaction, leftShift)
  }

  const markCommands = {
    bold: 'toggleBold',
    italic: 'toggleItalic',
    strike: 'toggleStrike',
    underline: 'toggleUnderline',
  }

  const selectStyleTarget = (editor, chain) => {
    const $cell = editor.isEditable ? cellAround(editor.state.selection.$head) : null
    if (!$cell) return chain.selectAll()

    const { doc } = editor.state
    return chain.setTextSelection({
      from: Selection.near(doc.resolve($cell.pos + 1), 1).from,
      to: Selection.near(doc.resolve($cell.pos + $cell.nodeAfter.nodeSize - 1), -1).to,
    })
  }

  const toggleMarkOn = (editor, property) => {
    const chain = editor.chain()

    const { empty } = editor.state.selection
    if (empty) selectStyleTarget(editor, chain)

    chain[markCommands[property]](property).run()
  }

  const toggleMark = (property) =>
    isMultiSelection.value
      ? toggleSelectedMark(property)
      : toggleMarkOn(activeEditor.value, property)

  const selectListBlock = (editor) => {
    const { state } = editor
    const doc = state.doc

    let selectionStart = null,
      selectionEnd = null

    doc.descendants((node, pos) => {
      if (!node.isTextblock) return

      selectionEnd = pos + node.nodeSize - 1

      if (!selectionStart) {
        selectionStart = pos + 1
      }
    })

    if (selectionStart && selectionEnd) {
      const selection = TextSelection.create(doc, selectionStart, selectionEnd)
      const transaction = state.tr.setSelection(selection)
      editor.view.dispatch(transaction)
    }
  }

  const getCSSString = (currentStyle, property, value) => {
    const val = property == 'opacity' ? `${value}%` : property == 'fontSize' ? `${value}px` : value
    const prop = property.replace(/([A-Z])/g, '-$1').toLowerCase()
    const newStyle = `${prop}: ${val}`
    return currentStyle ? `${currentStyle}; ${newStyle}` : newStyle
  }

  const getActiveListType = (editor) => {
    const { doc, selection } = editor.state
    const found = new Set()
    doc.nodesBetween(selection.from, selection.to, (node, pos) => {
      if (!node.isTextblock) return
      found.add(listValues[doc.resolve(pos).node(-1)?.type.name] || 'none')
    })
    return found.size == 1 ? [...found][0] : 'mixed'
  }

  const setListProperty = (editor, value) => {
    if (!editor.isEditable) selectListBlock(editor)

    const current = getActiveListType(editor)

    if (value == current) return

    if (value == 'none') return clearLists(editor)

    applyListType(editor, value == 'ordered' ? 'orderedList' : 'bulletList')
  }

  const clearLists = (editor) =>
    editor.commands.command(({ tr, state, commands }) => {
      const { from, to } = state.selection
      const { listItem } = state.schema.nodes
      const paragraphs = []
      state.doc.nodesBetween(from, to, (node, pos) => {
        if (node.isTextblock) paragraphs.push(pos + 1)
      })

      paragraphs.reverse().forEach((pos) => {
        commands.setTextSelection(pos)
        while (state.tr.selection.$from.node(-1)?.type == listItem) {
          if (!commands.liftListItem('listItem')) break
        }
      })

      joinNeighbouringLists(tr)
      tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map(from), tr.mapping.map(to)))
      return true
    })

  const applyListType = (editor, listType) =>
    editor.commands.command(({ tr, state }) => {
      const { from, to } = state.selection
      const { listItem, [listType]: list } = state.schema.nodes

      state.doc.nodesBetween(from, to, (node, pos) => {
        if (!node.isTextblock) return
        const $paragraph = tr.doc.resolve(tr.mapping.map(pos))
        const end = tr.doc.resolve($paragraph.pos + node.nodeSize)

        if ($paragraph.parent.type == listItem) tr.setNodeMarkup($paragraph.before(-1), list)
        else tr.wrap($paragraph.blockRange(end), [{ type: list }, { type: listItem }])
      })

      joinNeighbouringLists(tr)
      return true
    })

  const joinNeighbouringLists = (tr) => {
    const joins = []
    tr.doc.descendants((node, pos, parent, index) => {
      const previous = index && parent.child(index - 1)
      if (listValues[node.type.name] && previous?.type == node.type) joins.push(pos)
    })
    joins.reverse().forEach((pos) => tr.join(pos))
  }

  const setPropertyOn = (editor, property, value) => {
    const chain = editor.chain()

    if (property == 'list') return setListProperty(editor, value)

    const { empty } = editor.state.selection
    if (empty) selectStyleTarget(editor, chain)

    switch (property) {
      case 'textAlign':
        chain.setTextAlign(value).run()
        break
      case 'color':
        chain.setColor(value).run()
        break
      case 'lineHeight':
        editor.commands.setGlobalLineHeight(value)
        break
      default:
        chain
          .setMark('textStyle', {
            [property]: value,
          })
          .run()
        break
    }
  }

  const updateProperty = (property, value) => {
    if (!isMultiSelection.value) return setPropertyOn(activeEditor.value, property, value)
    if (property === 'opacity') return setSelectedOpacity(value)
    formatSelectedText(property, value)
  }

  const showFirstEditableStyles = () => {
    const element = firstEditableElement.value
    if (hasTextContent(element)) setEditorStyles(loadScratchEditor(element))
  }

  const selectedTextTargets = () =>
    activeElements.value.filter((el) => !el.locked && hasTextContent(el))

  const editContent = (element, runChain) => {
    const last = lastEdit(element)
    const editor = loadScratchEditor(element)
    runChain(editor)
    if (last && editor.state.doc.eq(last.doc)) {
      return { ...last, element, oldContent: last.newContent, oldWidth: last.newWidth }
    }
    const html = editor.getHTML()
    return {
      element,
      doc: editor.state.doc,
      oldContent: last ? element.content : patchedHTML(element.content),
      oldWidth: last?.newWidth,
      newContent: hasEmptyLine(editor.state.doc) ? patchedHTML(html) : html,
      anchor: growthAnchor(editor),
      left: element.left,
    }
  }

  const shiftGrowingEdits = (edits) => {
    const growing = edits.filter(
      (edit) => edit.oldContent !== edit.newContent && canGrow(edit.element, edit.anchor),
    )
    const widths = measureHTMLList(
      growing.flatMap((e) =>
        e.oldWidth == null ? [sanitizeSlideHTML(e.oldContent), e.newContent] : [e.newContent],
      ),
    ).map((size) => size.elementWidth)

    growing.forEach((edit) => {
      edit.oldWidth ??= widths.shift()
      edit.newWidth = widths.shift()
      const delta = edit.newWidth - edit.oldWidth
      edit.left -= edit.anchor === 'center' ? delta / 2 : delta
    })
  }

  const editCommands = ({ element, oldContent, newContent, left }) => {
    const command = (property, oldValue, newValue) =>
      editElementCommand({
        slideId: currentSlide.value.clientId,
        elementIds: [element.id],
        property,
        oldValue,
        newValue,
      })

    return [
      command('content', oldContent, newContent),
      command('left', element.left, left),
      command('editorMetadata', element.editorMetadata, undefined),
    ]
  }

  const buildContentCommands = (targets, runChain) => {
    const edits = targets.map((element) => editContent(element, runChain))
    shiftGrowingEdits(edits)
    lastEdits = new Map(edits.map((edit) => [edit.element.id, edit]))
    return edits.flatMap(editCommands)
  }

  const runSelectedBatch = (key, commands) => {
    if (commands.every((c) => c.oldValue === c.newValue)) return

    const slideId = currentSlide.value.clientId
    const elementIds = activeElementIds.value
    commandHistory.execute(
      batchCommand({
        slideId,
        elementIds,
        commands,
        coalesceKey: `${key}:${slideId}:${elementIds.join()}`,
      }),
    )
  }

  const editSelectedText = (runChain) =>
    runSelectedBatch('content', buildContentCommands(selectedTextTargets(), runChain))

  const setSelectedOpacity = throttleToFrame((value) => {
    const editable = activeElements.value.filter((el) => !el.locked)
    const textBoxes = editable.filter((el) => el.type === 'text')
    const others = editable.filter((el) => el.type !== 'text')

    const markOpacity = (editor) => setPropertyOn(editor, 'opacity', value)
    const opacityCommand = (element) =>
      editElementCommand({
        slideId: currentSlide.value.clientId,
        elementIds: [element.id],
        property: 'opacity',
        oldValue: element.opacity,
        newValue: value,
      })

    runSelectedBatch('opacity', [
      ...buildContentCommands(textBoxes, markOpacity),
      ...others.map(opacityCommand),
    ])
  })

  const formatSelectedText = throttleToFrame((property, value) =>
    editSelectedText((editor) => setPropertyOn(editor, property, value)),
  )

  const toggleSelectedMark = (property) => {
    const marked = selectedTextTargets().every((element) => {
      const editor = loadScratchEditor(element)
      editor.commands.selectAll()
      return editor.isActive(property)
    })

    const command = marked ? 'unsetMark' : 'setMark'
    editSelectedText((editor) => editor.chain().selectAll()[command](property).run())
  }

  function liveExtensionsFor(id, content) {
    if (!isLive()) {
      return null
    }

    return bindLiveText(id, content, reconcileEditorContent)
  }

  function watchStoredContent(isBound) {
    stopContentWatch?.()
    stopContentWatch = null
    if (!isBound) {
      stopContentWatch = watch(() => activeElement.value?.content, reconcileEditorContent)
    }
  }

  function textSource(content, liveExtensions) {
    if (liveExtensions) {
      return { extensions: [...extensions, ...liveExtensions] }
    }

    return { extensions, content }
  }

  function autofocusOn(element) {
    return element?.type === 'table' ? 'start' : 'all'
  }

  function createEditor(content, isEditable, liveExtensions) {
    activeEditor.value = new Editor({
      ...textSource(content, liveExtensions),
      editable: isEditable,
      parseOptions,
      autofocus: isEditable && autofocusOn(editorElement),
      onSelectionUpdate: ({ editor }) => setEditorStyles(editor),
      onTransaction: ({ editor, transaction }) => handleOnTransaction(editor, transaction),
    })

    if (liveExtensions) {
      activeEditor.value.on('destroy', unbindLiveText)
    }
  }

  function initTextEditor(givenId, content, isEditable = false, initialLineHeight = null) {
    if (isLive()) {
      pushLiveNow()
      activeEditor.value?.destroy()
    }

    const id = currentId(givenId)
    editorElement = findSlideElement(id)
    editorSlideId = currentSlide.value?.clientId
    lastCompositionId = null
    lastRenderedWidth = null
    nextTick(() => nextTick(() => (lastRenderedWidth ??= measuredAutoWidth(activeEditor.value))))

    const liveExtensions = liveExtensionsFor(id, content)
    watchStoredContent(!!liveExtensions)

    withRecordingSuppressed(() => {
      createEditor(content, isEditable, liveExtensions)

      if (initialLineHeight != null && !liveExtensions) {
        activeEditor.value.commands.setGlobalLineHeight(initialLineHeight)
        delete editorElement?.editorMetadata
      }
    })

    setEditorStyles(activeEditor.value)
  }

  return {
    activeEditor,
    editorStyles,
    toggleMark,
    updateProperty,
    formatSelectedText,
    showFirstEditableStyles,
    initTextEditor,
  }
}
