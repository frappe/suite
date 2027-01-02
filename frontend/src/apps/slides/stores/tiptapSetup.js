import { Extension, generateHTML } from '@tiptap/core'
import Bold from '@tiptap/extension-bold'
import BulletList from '@tiptap/extension-bullet-list'
import Color from '@tiptap/extension-color'
import ListItem from '@tiptap/extension-list-item'
import OrderedList from '@tiptap/extension-ordered-list'
import Paragraph from '@tiptap/extension-paragraph'
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import { TextAlign } from '@tiptap/extension-text-align'
import { TextStyle } from '@tiptap/extension-text-style'
import { Selection } from '@tiptap/extensions'
import { joinBackward } from '@tiptap/pm/commands'
import { Fragment, Slice } from '@tiptap/pm/model'
import { liftListItem } from '@tiptap/pm/schema-list'
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state'
import { cellAround, CellSelection } from '@tiptap/pm/tables'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { StarterKit } from '@tiptap/starter-kit'
import { Editor } from '@tiptap/vue-3'

import { isReceivedChange } from '@/apps/slides/collab/receivedChange'
import { scaleAwareColumnResizing } from '@/apps/slides/utils/columnResizing'
import { getDocFromHTML, hasListMarkup } from '@/apps/slides/utils/helpers'

const parseElementStyle = (attribute, value) => {
  if (!value) return null

  if (attribute == 'opacity') {
    const val = parseFloat(value)
    return isNaN(val) ? null : Math.round(val * 100)
  }

  if (attribute == 'fontWeight') {
    return /^\d+$/.test(value) && !['400', '700'].includes(value) ? value : null
  }

  return value
}

const renderAttributeHTML = (attribute, value) => {
  if (value == null) return {}

  const suffixes = {
    fontSize: 'px',
    letterSpacing: 'px',
  }

  const name = attribute.replace(/([A-Z])/g, '-$1').toLowerCase()

  if (attribute == 'opacity') {
    value = Number(value) / 100
    return { style: `${name}: ${value}` }
  }

  const suffix = suffixes[attribute] || ''
  const skipSuffix = typeof value == 'string' && value.includes(suffix)
  value = skipSuffix ? value : `${value}${suffix}`

  return value ? { style: `${name}: ${value}` } : {}
}

const CustomTextStyle = TextStyle.extend({
  addAttributes() {
    const attrs = {}

    const attributesList = [
      'fontSize',
      'textTransform',
      'fontFamily',
      'letterSpacing',
      'opacity',
      'fontWeight',
    ]

    attributesList.forEach((attr) => {
      attrs[attr] = {
        default: null,
        parseHTML: (element) => parseElementStyle(attr, element.style[attr]),
        renderHTML: (attributes) => renderAttributeHTML(attr, attributes[attr]),
      }
    })

    return attrs
  },
})

const CustomBold = Bold.extend({
  parseHTML() {
    return [
      ...this.parent().filter((rule) => rule.style !== 'font-weight'),
      { style: 'font-weight', getAttrs: (value) => /^(bold|700)$/.test(value) && null },
    ]
  },
})

export const hasTableNode = (doc) => {
  for (let i = 0; i < doc.childCount; i++) {
    if (doc.child(i).type.name === 'table') return true
  }
  return false
}

export const getCells = (doc) => {
  const cells = []
  doc.descendants((node, pos) => {
    if (!['tableCell', 'tableHeader'].includes(node.type.name)) return
    cells.push({ pos, node })
    return false
  })
  return cells
}

const cellsToClear = ({ selection, doc }) => {
  if (selection instanceof CellSelection) return selection
  if (!hasTableNode(doc) || selection.from !== 0 || selection.to !== doc.content.size) return null

  const cells = getCells(doc)
  return cells.length ? CellSelection.create(doc, cells[0].pos, cells[cells.length - 1].pos) : null
}

const getFirstMarks = (node) => {
  let marks = []
  node.descendants((child) => {
    if (!marks.length && child.isText) marks = child.marks
  })
  return marks
}

const emptiedCell = (cell, schema) => {
  const marks = getFirstMarks(cell)
  return schema.nodes.paragraph.create(cell.firstChild?.attrs, schema.text(ZWSP, marks))
}

const clearSelectedCells = ({ editor }) => {
  const { state, dispatch } = editor.view
  const selection = cellsToClear(state)
  if (!selection) return false

  const cells = []
  selection.forEachCell((cell, pos) => cells.push({ cell, pos }))

  const { tr } = state
  tr.setSelection(selection)
  cells.reverse().forEach(({ cell, pos }) => {
    tr.replaceWith(pos + 1, pos + cell.nodeSize - 1, emptiedCell(cell, state.schema))
  })

  dispatch(tr)
  return true
}

const PastePlainText = Extension.create({
  name: 'pastePlainText',

  priority: 90,

  addProseMirrorPlugins() {
    const pasteWithInheritedStyles = (view, event) => {
      if (hasListMarkup(event.clipboardData?.getData('text/html'))) return false

      const plainText = event.clipboardData?.getData('text/plain')
      if (!plainText) return false

      const { state, dispatch } = view
      const { selection, schema } = state
      const $line = selection.$from.parent.isTextblock
        ? selection.$from
        : TextSelection.findFrom(selection.$from, 1, true).$from
      const marks =
        state.storedMarks ||
        (selection.empty ? $line.marks() : $line.marksAcross(selection.$to) || $line.marks())
      const inList = isInList($line)
      const line = $line.parent
      const item = $line.node(-1)

      const blocks = plainText.split(/\r\n?|\n/).map((text) => {
        const paragraph = line.type.create(line.attrs, text ? schema.text(text, marks) : null)
        return inList ? item.type.create(item.attrs, paragraph) : paragraph
      })
      const depth = inList ? 2 : 1

      const tr = state.tr.replaceSelection(new Slice(Fragment.from(blocks), depth, depth))
      const emptyLines = []
      tr.doc.nodesBetween(tr.mapping.map(selection.from, -1), tr.selection.to, (node, pos) => {
        if (node.isTextblock && !node.content.size) emptyLines.push(pos)
      })
      emptyLines.reverse().forEach((pos) => tr.insert(pos + 1, schema.text(ZWSP, marks)))

      dispatch(tr)
      return true
    }

    const unwrapTables = (slice, view) => {
      if (hasTableNode(view.state.doc)) return slice

      const nodes = []
      let unwrapped = false

      slice.content.forEach((node) => {
        if (node.type.name !== 'table') {
          nodes.push(node)
          return
        }

        unwrapped = true
        node.descendants((child) => {
          if (!child.isTextblock) return true
          nodes.push(child)
          return false
        })
      })

      return unwrapped ? Slice.maxOpen(Fragment.fromArray(nodes)) : slice
    }

    const pastePlugin = new Plugin({
      props: { handlePaste: pasteWithInheritedStyles, transformPasted: unwrapTables },
    })

    return [pastePlugin]
  },
})

const getItemAttributes = (node) => {
  const paragraphNode = node.content?.firstChild
  const textNode = paragraphNode?.firstChild

  const attrs = {
    color: null,
    fontSize: null,
    fontFamily: null,
    letterSpacing: null,
    opacity: null,
    fontWeight: null,
  }

  if (textNode?.marks) {
    for (const mark of textNode.marks) {
      if (mark.type.name == 'textStyle') {
        const styleAttrs = { ...mark.attrs, fontSize: parseInt(mark.attrs.fontSize) }
        Object.assign(attrs, styleAttrs)
        return attrs
      }
    }
  }

  return attrs
}

const getItemStyle = (node, style = '') => {
  const { color, fontSize, fontFamily, letterSpacing, opacity, fontWeight } =
    getItemAttributes(node)

  const styleAttrs = [style]

  if (color != null) styleAttrs.push(`color: ${color};`)
  if (fontSize != null) styleAttrs.push(`font-size: ${fontSize}px;`)
  if (fontFamily != null) styleAttrs.push(`font-family: ${fontFamily};`)
  if (letterSpacing != null) styleAttrs.push(`letter-spacing: ${letterSpacing};`)
  if (opacity != null) styleAttrs.push(`--marker-opacity: ${opacity / 100};`)

  if (fontWeight != null) {
    styleAttrs.push(`font-weight: ${fontWeight};`)
  }

  styleAttrs.push(`line-height: ${node.attrs.lineHeight || '1.5'};`)

  return styleAttrs.join(' ')
}

const CustomListItem = ListItem.extend({
  addAttributes() {
    return {
      ...this.parent?.(),

      lineHeight: {
        default: '1.5',
        parseHTML: (element) => element.style.lineHeight || '1.5',
      },
    }
  },

  renderHTML({ node, HTMLAttributes, ...rest }) {
    const liAttrs = { ...HTMLAttributes }

    liAttrs.style = getItemStyle(node, liAttrs.style)

    return ['li', liAttrs, 0]
  },

  addNodeView() {
    return ({ node }) => {
      const dom = document.createElement('li')
      dom.style.cssText = getItemStyle(node)

      const update = (updated) => {
        if (updated.type != node.type) return false
        dom.style.cssText = getItemStyle(updated)
        return true
      }

      return { dom, contentDOM: dom, update }
    }
  },
})

export const ZWSP = '\u200B'

const isInList = ($pos) => {
  for (let d = $pos.depth; d > 0; d--) {
    const node = $pos.node(d)
    if (node.type.name === 'listItem') return true
  }
  return false
}

const isListItemEmpty = (pos) => {
  for (let d = pos.depth; d > 0; d--) {
    const node = pos.node(d)
    if (node.type.name === 'listItem') {
      let text = ''
      node.forEach((child) => {
        child.forEach((inline) => {
          text += inline.text || ''
        })
      })

      return text.replace(/\u200B/g, '').trim() === ''
    }
  }
  return false
}

const handleListItemEnterKey = (editor, pos, marks) => {
  const { state, view } = editor

  const { from } = state.selection
  const endPos = pos.end()

  if (isListItemEmpty(pos)) {
    liftListItem(state.schema.nodes.listItem)(state, view.dispatch)
    return true
  }

  if (from < endPos) {
    editor.commands.splitListItem('listItem')
    return true
  }

  let tr = state.tr.replaceWith(endPos, endPos, state.schema.text(ZWSP, marks))
  tr = tr.setSelection(TextSelection.create(tr.doc, endPos))
  view.dispatch(tr)

  editor.commands.splitListItem('listItem')

  return true
}

const addEmptyLineBefore = (state, view, pos, marks) => {
  let tr = view.state.tr
  tr.insert(pos.start(), state.schema.text(ZWSP, marks))
  tr = tr.setStoredMarks(marks)
  view.dispatch(tr)
  return true
}

const getCursorPositionFlags = (pos) => {
  const parent = pos.parent

  return {
    isCursorAtStart: pos.parentOffset === 0,
    isCursorAtEnd: pos.parentOffset === parent.content.size,
  }
}

const handleEnterKey = (editor) => {
  const { state, view } = editor
  const { selection, storedMarks } = state
  const $pos = selection.$from

  const marks = storedMarks || $pos.marks()

  if (isInList($pos)) {
    return handleListItemEnterKey(editor, $pos, marks)
  }

  const didSplit = editor.commands.splitBlock()

  if (!didSplit) return false

  const { isCursorAtStart, isCursorAtEnd } = getCursorPositionFlags($pos)

  let tr = view.state.tr

  if (isCursorAtStart) {
    return addEmptyLineBefore(state, view, $pos, marks)
  } else if (isCursorAtEnd) {
    tr.insertText(ZWSP)
  }

  tr = tr.setStoredMarks(marks)

  view.dispatch(tr)

  return true
}

function getFirstTextNodeInsideSelection(state) {
  const { from, to } = state.selection
  let foundText = null

  state.doc.nodesBetween(from, to, (node) => {
    if (node.isText) {
      foundText = node
      return false
    }
  })

  return foundText
}

const getMarksForPlaceholder = (state) => {
  let marks = state.storedMarks || state.selection.$from.marks()

  if (!marks || marks.length === 0) {
    const firstText = getFirstTextNodeInsideSelection(state)
    marks = firstText ? firstText.marks : []
  }

  return marks
}

const getFirstTextblockAttrs = (doc) => {
  let attrs = null
  doc.descendants((node) => {
    if (!attrs && node.isTextblock) attrs = node.attrs
    return !attrs
  })
  return attrs
}

const addPlaceholderAndRetainMarks = (event, view, start, end) => {
  event.preventDefault()

  const state = view.state
  const marks = getMarksForPlaceholder(state)
  const blockAttrs = state.doc.resolve(start).depth ? null : getFirstTextblockAttrs(state.doc)

  let tr = state.tr
  tr = tr.replaceWith(start, end, state.schema.text(ZWSP, marks))
  if (blockAttrs) tr = tr.setNodeMarkup(start, undefined, blockAttrs)
  tr = tr.setStoredMarks(marks)
  tr = tr.setSelection(TextSelection.create(tr.doc, start + 1))
  view.dispatch(tr)

  return true
}

const removePlaceholderAndJoinBackward = (event, view, start, end) => {
  event.preventDefault()

  const tr = view.state.tr.delete(start, end).setMeta('addToHistory', false)
  view.dispatch(tr)

  joinBackward(view.state, view.dispatch)

  return true
}

const getSelectionRange = (selection) => {
  const $from = selection.$from
  const $to = selection.$to

  return {
    from: $from.pos,
    to: $to.pos,
    start: $from.start(),
    end: $from.end(),
  }
}

const getTextForSelection = ($from) => {
  return $from.parent.textContent || ''
}

const getPrevNode = ($from, view) => {
  const blockDepth = $from.depth
  const posBeforeBlock = $from.before(blockDepth)

  const resolved = view.state.doc.resolve(posBeforeBlock)
  return resolved.nodeBefore
}

const joinBackwardAfterPlaceholder = (view) => {
  joinBackward(view.state, view.dispatch)

  let tr = view.state.tr
  const newPos = view.state.selection.$from.pos
  tr = tr.delete(newPos - 1, newPos)
  view.dispatch(tr)

  return true
}

const joinIntoPrevList = (event, view, $from) => {
  event.preventDefault()

  const { state } = view
  const posBeforeBlock = $from.before($from.depth)
  const posAfterBlock = $from.after($from.depth)

  let tr = state.tr.delete(posBeforeBlock, posAfterBlock)

  const resolvedPos = tr.doc.resolve(posBeforeBlock - 1)
  tr = tr.setSelection(TextSelection.near(resolvedPos, -1))

  view.dispatch(tr)
  return true
}

const createListItemWithMarks = (event, view, listType) => {
  const { selection, schema } = view.state
  const $from = selection.$from

  const marks = $from.parent.content.firstChild?.marks ?? []

  event.preventDefault()

  const { start, end } = getSelectionRange(selection)

  const zwsp = schema.text(ZWSP, marks)
  const listItemPara = schema.nodes.paragraph.create($from.parent.attrs, zwsp)
  const listItem = schema.nodes.listItem.create(null, listItemPara)

  const nodeType = listType === 'unordered' ? schema.nodes.bulletList : schema.nodes.orderedList
  const listNode = nodeType.create(null, listItem)

  const tr = view.state.tr.replaceWith(start - 1, end, listNode)

  const resolvedPos = tr.doc.resolve(start + listNode.nodeSize - 4)
  tr.setSelection(TextSelection.near(resolvedPos))

  view.dispatch(tr)
  return true
}

const handleSpaceKey = (event, view) => {
  const { selection } = view.state
  const $from = selection.$from

  if (isInList($from)) return

  const text = getTextForSelection($from)

  if (text === '-' || text === `${ZWSP}-`) {
    return createListItemWithMarks(event, view, 'unordered')
  }

  if (/^1\.$/.test(text) || new RegExp(`^${ZWSP}1\\.$`).test(text)) {
    return createListItemWithMarks(event, view, 'ordered')
  }
}

const handleBackspaceInListItem = (event, view, $from) => {
  const { selection } = view.state
  const { from, to, start, end } = getSelectionRange(selection)
  const text = getTextForSelection($from)

  const lastCharOnLine = text.length === 1 && text !== ZWSP
  const isEntireParagraphSelected = start !== end && from === start && to === end

  if (lastCharOnLine || isEntireParagraphSelected) {
    return addPlaceholderAndRetainMarks(event, view, start, end)
  }

  if (text === ZWSP) {
    event.preventDefault()
    liftListItem(view.state.schema.nodes.listItem)(view.state, view.dispatch)
    return true
  }

  return false
}

const handleKeyDown = (view, event) => {
  if (event.key === ' ') return handleSpaceKey(event, view)

  if (event.key !== 'Backspace') return false

  const { selection, doc } = view.state
  const $from = selection.$from

  const spansWholeDoc = selection.from === 0 && selection.to === doc.content.size
  if (selection instanceof CellSelection || (hasTableNode(doc) && spansWholeDoc)) return false

  if (isInList($from)) return handleBackspaceInListItem(event, view, $from)

  const text = getTextForSelection($from)
  if (text === undefined) return false

  const { from, to, start, end } = getSelectionRange(selection)

  const lastCharOnLine = text.length === 1 && text !== ZWSP
  const isEntireParagraphSelected = start !== end && from === start && to === end
  const isFullDocSelected = from === 0 && to === view.state.doc.content.size

  if (lastCharOnLine || isEntireParagraphSelected || isFullDocSelected) {
    return addPlaceholderAndRetainMarks(event, view, start, end)
  }

  const prevNode = getPrevNode($from, view)

  if (text === ZWSP && prevNode && prevNode.isTextblock) {
    return removePlaceholderAndJoinBackward(event, view, start, end)
  }

  if (
    text === ZWSP &&
    prevNode &&
    (prevNode.type.name === 'bulletList' || prevNode.type.name === 'orderedList')
  ) {
    return joinIntoPrevList(event, view, $from)
  }

  if (text === ZWSP) {
    event.preventDefault()
    return true
  }

  const caretAtLineStart = selection.empty && $from.parentOffset === 0
  if (caretAtLineStart && prevNode && prevNode.isTextblock && prevNode.textContent === ZWSP) {
    return joinBackwardAfterPlaceholder(view)
  }

  return false
}

const handleTextInput = (view, from, to, text) => {
  const { state } = view

  const $pos = state.selection.$from
  const { selection } = state
  const { start, end } = getSelectionRange(selection)

  const lineText = getTextForSelection($pos)
  const isEmptyLine = lineText.replace(/\u200B/g, '') === ''
  const isEntireParagraphSelected = from === start && to === end

  if (!isEmptyLine && !isEntireParagraphSelected) return false

  const marks = getMarksForPlaceholder(state)

  let tr = state.tr
  tr = tr.replaceWith(start, end, state.schema.text(text, marks))
  tr = tr.setStoredMarks(marks)

  const cursorPos = tr.mapping.map(end)
  tr = tr.setSelection(TextSelection.near(tr.doc.resolve(cursorPos)))

  view.dispatch(tr)

  return true
}

const getNearestTextMarks = ($from) => {
  let start = 0
  let end = $from.doc.content.size

  for (let depth = $from.depth; depth > 0; depth--) {
    if ($from.node(depth).type.spec.isolating) {
      start = $from.start(depth)
      end = $from.end(depth)
      break
    }
  }

  let before = null
  let after = null

  $from.doc.nodesBetween(start, end, (node, pos) => {
    if (!node.isText) return
    if (pos < $from.pos) before = node.marks
    else after = after || node.marks
  })

  return before || after || []
}

const inheritMarksOnBlankLine = (state) => {
  const { selection, storedMarks } = state
  if (storedMarks || !selection.empty || selection.$from.parent.content.size) return null

  const marks = getNearestTextMarks(selection.$from)

  return marks.length ? state.tr.setStoredMarks(marks) : null
}

const styleForMarks = (marks) =>
  marks
    .map((mark) => mark.type.spec.toDOM?.(mark, true)?.[1]?.style)
    .filter(Boolean)
    .join('; ')

const blankLineDecorations = (state) => {
  const decorations = []
  let prevStyle = null

  state.doc.descendants((node, pos) => {
    if (node.type.spec.isolating) return false
    if (node.type.name !== 'paragraph') return

    if (node.content.size) {
      prevStyle = styleForMarks(node.firstChild?.marks ?? []) || prevStyle
    } else if (prevStyle) {
      decorations.push(Decoration.node(pos, pos + node.nodeSize, { style: prevStyle }))
    }

    return false
  })

  return DecorationSet.create(state.doc, decorations)
}

const styledEmptyLinePlugin = new Plugin({
  key: new PluginKey('styledEmptyLinePlugin'),
  props: {
    handleKeyDown,
    handleTextInput,
    decorations: blankLineDecorations,
  },
  appendTransaction: (transactions, oldState, newState) => {
    if (transactions.every(isReceivedChange)) {
      return null
    }

    return inheritMarksOnBlankLine(newState)
  },
})

const StyledEmptyLine = Extension.create({
  name: 'StyledEmptyLine',

  addKeyboardShortcuts() {
    return {
      Enter: ({ editor }) => handleEnterKey(editor),
    }
  },

  addProseMirrorPlugins() {
    return [styledEmptyLinePlugin]
  },
})

const INDENT = '\t'

const getSelectedTextblocks = (state) => {
  const { from, to, empty } = state.selection
  const blocks = []

  state.doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isTextblock) return

    const start = pos + 1
    if (empty || (start < to && start + node.content.size > from)) blocks.push({ node, pos })
  })

  return blocks
}

const readLineStart = (node, pos) => {
  const heldByPlaceholder = node.textContent.startsWith(ZWSP)

  return {
    pos: pos + 1 + (heldByPlaceholder ? 1 : 0),
    text: heldByPlaceholder ? node.textContent.slice(1) : node.textContent,
  }
}

const addIndent = ({ editor }) => {
  const { state, dispatch } = editor.view
  if (isInList(state.selection.$from)) return true

  const { tr, selection, schema } = state
  const blocks = getSelectedTextblocks(state)

  if (blocks.length < 2) {
    tr.replaceWith(selection.from, selection.to, schema.text(INDENT, getMarksForPlaceholder(state)))
  } else {
    blocks.reverse().forEach(({ node, pos }) => {
      tr.insert(readLineStart(node, pos).pos, schema.text(INDENT, getFirstMarks(node)))
    })
  }

  dispatch(tr)
  return true
}

const removeIndent = ({ editor }) => {
  const { state, dispatch } = editor.view
  if (isInList(state.selection.$from)) return true

  const { tr } = state
  let outdented = false

  getSelectedTextblocks(state)
    .reverse()
    .forEach(({ node, pos }) => {
      const line = readLineStart(node, pos)
      if (!line.text.startsWith(INDENT)) return

      tr.delete(line.pos, line.pos + 1)
      outdented = true
    })

  if (outdented) dispatch(tr)

  return true
}

const LineIndent = Extension.create({
  name: 'lineIndent',
  priority: 50,

  addKeyboardShortcuts() {
    return {
      Tab: addIndent,
      'Shift-Tab': removeIndent,
    }
  },
})

const updateParagraphHTML = (doc, p, prevSpanStyles) => {
  p.innerHTML = ''

  const span = doc.createElement('span')
  span.setAttribute('style', prevSpanStyles)
  span.innerHTML = ZWSP

  p.appendChild(span)
}

export const patchEmptyParagraphs = (htmlString) => {
  let didUpdate = false

  const doc = getDocFromHTML(htmlString)

  const allParagraphs = Array.from(doc.body.querySelectorAll('p'))
  let prevSpanStyles = null

  allParagraphs.forEach((p) => {
    if (p.closest('td, th')) return

    const isEmpty = p.textContent.trim() === ''
    const firstSpan = p.querySelector('span')

    if (!isEmpty && firstSpan) {
      prevSpanStyles = firstSpan.getAttribute('style') || ''
      return
    }

    if (isEmpty && prevSpanStyles) {
      if (!didUpdate) didUpdate = true

      updateParagraphHTML(doc, p, prevSpanStyles)
    }
  })

  return {
    wasUpdated: didUpdate,
    updatedHTML: didUpdate ? doc.body.innerHTML : htmlString,
  }
}

const CustomParagraph = Paragraph.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      textAlign: {
        default: null,
        parseHTML: (element) => {
          const val = element.style.textAlign
          return ['left', 'center', 'right', 'justify'].includes(val) ? val : null
        },
        renderHTML: (attributes) =>
          attributes.textAlign ? { style: `text-align: ${attributes.textAlign}` } : {},
      },
      lineHeight: {
        default: '1.5',

        parseHTML: (element) => {
          return element.style.lineHeight || '1.5'
        },
        renderHTML: (attributes) =>
          attributes.lineHeight ? { style: `line-height: ${attributes.lineHeight}` } : {},
      },
    }
  },
})

const LineHeight = Extension.create({
  name: 'lineHeight',

  addCommands() {
    return {
      setGlobalLineHeight:
        (lineHeight) =>
        ({ tr, state, dispatch }) => {
          state.doc.descendants((node, pos) => {
            if (
              node.type === state.schema.nodes.paragraph ||
              node.type === state.schema.nodes.listItem
            ) {
              tr.setNodeMarkup(pos, undefined, {
                ...node.attrs,
                lineHeight,
              })
            }
          })

          tr.setMeta('addToHistory', true)

          if (dispatch) dispatch(tr)
          return true
        },
    }
  },
})

const cellAttributes = {
  backgroundColor: {
    default: null,
    parseHTML: (element) => element.style.backgroundColor || null,
    renderHTML: ({ backgroundColor }) =>
      backgroundColor ? { style: `background-color: ${backgroundColor}` } : {},
  },
}

const withCellAttributes = (extension) =>
  extension.extend({
    addAttributes() {
      return { ...this.parent?.(), ...cellAttributes }
    },
    parseHTML() {
      return (this.parent?.() || []).map((rule) => ({ ...rule, preserveWhitespace: false }))
    },
  })

const getCellAlign = (doc) => {
  let align = null
  doc.descendants((node) => {
    if (!align && node.type.name === 'paragraph') align = node.attrs.textAlign
  })
  return align
}

export const seedNewCells = ({ tr }) => {
  const cells = getCells(tr.doc)
  const width = cells[0]?.node.attrs.colwidth?.[0]
  const marks = getFirstMarks(tr.doc)
  const align = getCellAlign(tr.doc)

  cells.reverse().forEach(({ pos, node }) => {
    if (!node.textContent) tr.insert(pos + 2, tr.doc.type.schema.text(ZWSP, marks))
    if (width && !node.attrs.colwidth) tr.setNodeAttribute(pos, 'colwidth', [width])
    if (align && !node.firstChild?.attrs.textAlign) tr.setNodeAttribute(pos + 1, 'textAlign', align)
  })
  return true
}

const getWidthPerColumn = (table) => {
  const widths = []
  table.forEach((row) =>
    row.forEach((cell, _offset, index) => {
      if (!widths[index] && cell.attrs.colwidth) widths[index] = cell.attrs.colwidth[0]
    }),
  )
  return widths
}

const hasBareCell = (doc) => {
  let bare = false
  doc.descendants((node) => {
    if (['tableCell', 'tableHeader'].includes(node.type.name) && !node.attrs.colwidth) bare = true
  })
  return bare
}

const ColumnWidths = Extension.create({
  name: 'columnWidths',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        appendTransaction: (transactions, oldState, state) => {
          if (!transactions.some((transaction) => transaction.docChanged)) return null

          if (transactions.every(isReceivedChange)) {
            return null
          }

          if (hasBareCell(oldState.doc)) return null

          const { tr } = state
          let seeded = false

          state.doc.descendants((table, tablePos) => {
            if (table.type.name !== 'table') return
            const widths = getWidthPerColumn(table)
            const fallback = widths.find(Boolean)
            if (!fallback) return false

            table.forEach((row, rowOffset) => {
              row.forEach((cell, cellOffset, index) => {
                if (cell.attrs.colwidth) return

                tr.setNodeAttribute(
                  tablePos + 2 + rowOffset + cellOffset,
                  'colwidth',
                  Array(cell.attrs.colspan).fill(widths[index] || fallback),
                )
                seeded = true
              })
            })

            return false
          })

          return seeded ? tr : null
        },
      }),
    ]
  },
})

const EmptyCellCaret = Extension.create({
  name: 'emptyCellCaret',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        appendTransaction: (_transactions, _oldState, state) => {
          const { selection, doc } = state
          if (selection.empty || !(selection instanceof TextSelection)) return null
          if (!cellAround(selection.$from)) return null
          if (!selection.$from.sameParent(selection.$to)) return null
          if (doc.textBetween(selection.from, selection.to) !== ZWSP) return null

          return state.tr.setSelection(TextSelection.create(doc, selection.to))
        },
      }),
    ]
  },
})

const ScaledColumnResizing = Extension.create({
  name: 'scaledColumnResizing',

  priority: 200,

  addProseMirrorPlugins() {
    return [scaleAwareColumnResizing({ cellMinWidth: 25, defaultCellMinWidth: 25 })]
  },
})

export const extensions = [
  StarterKit.configure({
    undoRedo: false,
    paragraph: false,
    bulletList: false,
    orderedList: false,
    listItem: false,
    trailingNode: false,
    heading: false,
    blockquote: false,
    codeBlock: false,
    horizontalRule: false,
    bold: false,
  }),
  CustomBold,
  CustomParagraph,
  CustomListItem,
  CustomTextStyle,
  Color,
  TextAlign.configure({
    types: ['paragraph'],
  }),
  PastePlainText,
  BulletList.configure({
    keepAttributes: true,
    keepMarks: true,
  }),
  OrderedList.configure({
    keepAttributes: true,
    keepMarks: true,
  }),
  StyledEmptyLine,
  LineIndent,
  LineHeight,
  Selection.configure({ className: 'persisted-selection' }),
  Table.extend({
    addKeyboardShortcuts() {
      return {
        ...this.parent?.(),
        Backspace: clearSelectedCells,
        'Mod-Backspace': clearSelectedCells,
        Delete: clearSelectedCells,
        'Mod-Delete': clearSelectedCells,
        Tab: () => {
          if (this.editor.commands.goToNextCell()) return true
          if (!this.editor.can().addRowAfter()) return false
          return this.editor.chain().addRowAfter().command(seedNewCells).goToNextCell().run()
        },
      }
    },
  }).configure({ resizable: false, View: null }),
  TableRow,
  withCellAttributes(TableCell),
  withCellAttributes(TableHeader),
  ScaledColumnResizing,
  EmptyCellCaret,
  ColumnWidths,
]

function markWithoutFontWeight(mark) {
  if (mark.type !== 'textStyle' || !mark.attrs) {
    return mark
  }

  const { fontWeight: _ignored, ...attrs } = mark.attrs
  return { ...mark, attrs }
}

function withoutFontWeight(json) {
  const cleaned = { ...json }
  if (json.content) {
    cleaned.content = json.content.map(withoutFontWeight)
  }

  if (json.marks) {
    cleaned.marks = json.marks.map(markWithoutFontWeight)
  }

  return cleaned
}

export function oldBodyHTML(json) {
  return generateHTML(withoutFontWeight(json), extensions)
}
