import { createNodeFromContent } from '@tiptap/core'
import { toast as nToast, useFileUpload } from 'frappe-ui'

import { purgeNodes } from '@/apps/writer/drive'
import { findTab } from '@/apps/writer/extensions/tabs'
import { randomId } from '@/platform/random-id'
import { translate as __ } from '@/platform/translation'

const IMAGE_EXTENSIONS = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/bmp': 'bmp',
  'image/svg+xml': 'svg',
  'image/tiff': 'tiff',
}

async function _uploadImage(element, fileId, uploaded) {
  const buffer = await element.readAsArrayBuffer()
  const ext = IMAGE_EXTENSIONS[element.contentType] || 'png'
  const file = new File([buffer], `image.${ext}`, {
    type: element.contentType || 'application/octet-stream',
  })
  const fileUpload = useFileUpload()
  const result = await fileUpload.upload(file, {
    params: { file_id: fileId },
    upload_endpoint: '/api/method/suite.writer.api.embed.add',
  })
  const id = new URLSearchParams(result.file_url.split('?')[1]).get('id')
  if (id) uploaded.push(id)
  return { src: result.file_url }
}

async function _discardUploads(uploaded) {
  if (!uploaded.length) return
  try {
    await purgeNodes(uploaded)
  } catch (e) {
    console.error('Could not remove images from the failed import:', e)
  }
}

function _normaliseHeaderRow(table) {
  Array.from(table.rows).forEach((row, index) => {
    const wanted = index === 0 ? 'TH' : 'TD'
    for (const cell of Array.from(row.cells)) {
      if (cell.tagName === wanted) continue
      const replacement = document.createElement(wanted)
      for (const attr of Array.from(cell.attributes)) {
        replacement.setAttribute(attr.name, attr.value)
      }
      replacement.innerHTML = cell.innerHTML
      cell.replaceWith(replacement)
    }
  })
}

function _stripCellEmphasis(table) {
  for (const cell of Array.from(table.querySelectorAll('th, td'))) {
    for (const bold of Array.from(cell.querySelectorAll('strong, b'))) {
      bold.replaceWith(...bold.childNodes)
    }
  }
}

const SAFE_LINK = /^(?:https?|mailto|tel|ftp|ftps|sms|xmpp):|^[#/]/i

function _sanitise(container) {
  for (const el of Array.from(container.querySelectorAll('*'))) {
    for (const { name } of Array.from(el.attributes)) {
      if (name.toLowerCase().startsWith('on')) el.removeAttribute(name)
    }
  }
  for (const link of Array.from(container.querySelectorAll('a[href]'))) {
    if (!SAFE_LINK.test(link.getAttribute('href').trim())) link.removeAttribute('href')
  }
  for (const el of Array.from(container.querySelectorAll('script, style, iframe, object, embed'))) {
    el.remove()
  }
}

function _ensureCellContent(table) {
  for (const cell of Array.from(table.querySelectorAll('th, td'))) {
    if (cell.children.length) continue
    const p = document.createElement('p')
    p.append(...cell.childNodes)
    cell.appendChild(p)
  }
}

export function _normaliseHtml(html) {
  const container = document.createElement('div')
  container.innerHTML = html
  _sanitise(container)
  for (const table of Array.from(container.querySelectorAll('table'))) {
    _normaliseHeaderRow(table)
    _stripCellEmphasis(table)
    _ensureCellContent(table)
  }
  return container.innerHTML
}

export async function _convertDocxToHtml(file, fileId, uploaded) {
  const mammoth = await import('mammoth')
  const arrayBuffer = await file.arrayBuffer()
  const { value: html, messages } = await mammoth.convertToHtml(
    { arrayBuffer },
    { convertImage: mammoth.images.imgElement((el) => _uploadImage(el, fileId, uploaded)) },
  )
  return { html: html ? _normaliseHtml(html) : html, messages }
}

function _insertAtEnd(editor, content) {
  editor.chain().focus().insertContentAt(editor.state.doc.content.size, content).run()
}

function _insertInNewTab(editor, content, label) {
  const id = randomId()
  editor.commands.createTab({ id, label })
  const tab = findTab(editor.state.doc, id)
  if (!tab) {
    return _insertAtEnd(editor, content)
  }

  const tabContentRange = {
    from: tab.pos + 1,
    to: tab.pos + tab.node.nodeSize - 1,
  }
  editor.commands.insertContentAt(tabContentRange, content)
}

export async function importDocx(file, { editor, currentFileId }) {
  const ed = editor.value
  if (!ed) return
  const uploaded = []
  try {
    const { html, messages } = await _convertDocxToHtml(file, currentFileId, uploaded)
    if (!html) {
      await _discardUploads(uploaded)
      nToast.error(__('The document appears to be empty.'))
      return
    }

    const parseOptions = {
      preserveWhitespace: 'full',
      ...ed.options.parseOptions,
    }
    const content = createNodeFromContent(html, ed.schema, { parseOptions })
    function reportTooLarge() {
      nToast.error(__('This file is too large to import.'))
    }

    if (ed.storage.pasteSizeGuard?.refuses(content, reportTooLarge)) {
      await _discardUploads(uploaded)
      return
    }

    if (ed.isEmpty) {
      _insertAtEnd(ed, content)
    } else {
      _insertInNewTab(ed, content, file.name.replace(/\.docx$/i, ''))
    }

    if (messages?.some((m) => m.type === 'error')) {
      nToast.error(__('Document imported, but some content could not be converted.'))
    } else {
      nToast.success(__('Document imported successfully.'))
    }
  } catch (e) {
    console.error(e)
    await _discardUploads(uploaded)
    nToast.error(__('Failed to import DOCX file.'))
  }
}
