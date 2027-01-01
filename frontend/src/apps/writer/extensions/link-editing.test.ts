import { Editor } from '@tiptap/core'
import { afterEach, describe, expect, it } from 'vitest'

import { bubbleMenuShouldShow } from '@/apps/writer/components/core-editor/bubble-menu'
import { writerSchema } from '@/apps/writer/schema'

import {
  applyLink,
  editableLinkText,
  isEditingLink,
  LinkEditing,
  normalizeHref,
  removeLink,
} from './link-editing'

let editor: Editor | null = null

function open(content: string) {
  editor = new Editor({ extensions: [...writerSchema(), LinkEditing], content })
  return editor
}

afterEach(() => {
  editor?.destroy()
  editor = null
})

describe('link editing', () => {
  it('opens on the whole link the caret is in, and hides the selection bubble menu', () => {
    const target = open('<p>Read <a href="https://frappe.io">the docs</a> first</p>')
    target.commands.setTextSelection(10)
    target.commands.openLinkEditor()

    const { from, to } = target.state.selection
    expect(target.state.doc.textBetween(from, to)).toBe('the docs')
    expect(isEditingLink(target.state)).toBe(true)
    const shouldShow = bubbleMenuShouldShow()
    expect(shouldShow({ state: target.state, from, to })).toBe(false)
  })

  it('stops editing when the caret moves elsewhere', () => {
    const target = open('<p>Read <a href="https://frappe.io">the docs</a> first</p>')
    target.commands.setTextSelection(10)
    target.commands.openLinkEditor()
    target.commands.setTextSelection(2)
    expect(isEditingLink(target.state)).toBe(false)
  })

  it('links selected text and inserts a typed address at a bare caret', () => {
    const target = open('<p>Read the docs</p>')
    target.commands.setTextSelection({ from: 6, to: 14 })
    applyLink(target, 'https://frappe.io')
    target.commands.setTextSelection(1)
    applyLink(target, '/d/abc')

    expect(target.getHTML()).toContain(
      '<a target="_blank" rel="noopener noreferrer nofollow" href="/d/abc">/d/abc</a>Read',
    )
    expect(target.getHTML()).toContain('href="https://frappe.io">the docs</a>')
  })

  it('shows the given text in place of the address', () => {
    const target = open('<p>Try , today</p>')
    target.commands.setTextSelection(5)
    applyLink(target, 'https://frappe.io/crm', 'Frappe CRM')

    expect(target.getHTML()).toContain('href="https://frappe.io/crm">Frappe CRM</a>')
    expect(target.state.doc.textContent).toBe('Try Frappe CRM, today')
  })

  it('renames a link and keeps its other formatting, or keeps the text when it is unchanged', () => {
    const target = open('<p>Read <a href="https://frappe.io"><strong>the docs</strong></a></p>')
    target.commands.setTextSelection(10)
    target.commands.openLinkEditor()
    expect(editableLinkText(target.state)).toBe('the docs')
    applyLink(target, 'https://frappe.io/docs', 'the guide')

    expect(target.getHTML()).toContain(
      'href="https://frappe.io/docs"><strong>the guide</strong></a>',
    )

    target.commands.setTextSelection(10)
    target.commands.openLinkEditor()
    applyLink(target, 'https://frappe.io/crm', 'the guide')
    expect(target.getHTML()).toContain(
      'href="https://frappe.io/crm"><strong>the guide</strong></a>',
    )
  })

  it('offers no text field when the selection spans paragraphs', () => {
    const target = open('<p>One</p><p>Two</p>')
    target.commands.setTextSelection({ from: 2, to: 8 })
    expect(editableLinkText(target.state)).toBeNull()
  })

  it('removes the link the caret is in and keeps its text', () => {
    const target = open('<p>Read <a href="https://frappe.io">the docs</a> first</p>')
    target.commands.setTextSelection(10)
    removeLink(target)
    expect(target.getHTML()).toBe('<p>Read the docs first</p>')
    expect(target.state.selection.from).toBe(10)
  })

  it('accepts web, mail and phone links and paths, and adds https to a bare host', () => {
    expect(normalizeHref('frappe.io')).toBe('https://frappe.io')
    expect(normalizeHref('mailto:a@b.co')).toBe('mailto:a@b.co')
    expect(normalizeHref('/d/abc')).toBe('/d/abc')
    expect(normalizeHref('notalink')).toBeNull()
    expect(normalizeHref('intranet')).toBeNull()
    expect(normalizeHref('http://intranet')).toBe('http://intranet')
    expect(normalizeHref('https://intranet:8080/wiki')).toBe('https://intranet:8080/wiki')
    expect(normalizeHref('http://')).toBeNull()
    expect(normalizeHref('javascript:alert(1)')).toBeNull()
  })
})
