import type { Editor } from '@tiptap/core'
import { DOMSerializer, Fragment, Node as PMNode } from '@tiptap/pm/model'
import { EditorState, Plugin, PluginKey, TextSelection, type PluginSpec } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { VueNodeViewRenderer } from '@tiptap/vue-3'
import { ySyncPluginKey } from '@tiptap/y-tiptap'
import type { Doc } from 'yjs'

import { TabNode } from '@/apps/writer/schema'
import { randomId } from '@/platform/random-id'

import TabView from './components/TabView.vue'

type TabMatch = { node: PMNode; pos: number }

declare module '@tiptap/core' {
  interface Storage {
    tab: { activeTabId: string | null }
  }
  interface Commands<ReturnType> {
    tab: {
      changeTab: (tabId: string, changed?: boolean, focus?: boolean) => ReturnType
      reorderTab: (tabId: string, newIndex: number) => ReturnType
      renameTab: (tabId: string, newLabel: string, refocus?: boolean) => ReturnType
      deleteTab: (tabId: string) => ReturnType
      createTab: (attrs?: { id?: string; label?: string; order?: number }) => ReturnType
    }
  }
}

export const tabsIn = (doc: PMNode): TabMatch[] => {
  const tabs: TabMatch[] = []
  doc.forEach((node, offset) => {
    if (node.type.name === 'tab') tabs.push({ node, pos: offset })
  })
  return tabs
}

export const findTab = (doc: PMNode, id: string): TabMatch | null =>
  tabsIn(doc).find((tab) => tab.node.attrs.id === id) || null

export const FIRST_TAB_ID = 'main'
const FIRST_TAB_HTML_ID = 'first-tab'
const FIRST_TAB_LABEL = 'firstTabLabel'
const UNNAMED_TAB = 'Untitled'
const LONGEST_TAB_NAME = 30

function hasText(block: PMNode, typeName: string) {
  return block.type.name === typeName && !!block.textContent.trim()
}

function nameFromContent(blocks: readonly PMNode[]): string {
  const block =
    blocks.find((candidate) => hasText(candidate, 'heading')) ??
    blocks.find((candidate) => hasText(candidate, 'paragraph'))
  if (!block) return UNNAMED_TAB
  const text = block.textContent.trim()
  return text.length > LONGEST_TAB_NAME ? `${text.slice(0, LONGEST_TAB_NAME).trimEnd()}…` : text
}

export function storedFirstTabLabel(ydoc: Doc): string | null {
  const label: unknown = ydoc.getMap('meta').get(FIRST_TAB_LABEL)
  return typeof label === 'string' ? label : null
}

function firstTabBlocks(doc: PMNode): TabMatch[] {
  const blocks: TabMatch[] = []
  function collectBlock(node: PMNode, pos: number) {
    if (node.type.name !== 'tab') {
      blocks.push({ node, pos })
    }
  }

  doc.forEach(collectBlock)

  return blocks
}

function metaMap(state: EditorState) {
  return ySyncPluginKey.getState(state)?.doc?.getMap('meta')
}

function firstTabLabel(state: EditorState): string | null {
  const ydoc = ySyncPluginKey.getState(state)?.doc
  if (!ydoc) {
    return null
  }

  return storedFirstTabLabel(ydoc)
}

export function tabIdAt(doc: PMNode, pos: number): string {
  const $pos = doc.resolve(pos)
  if (!$pos.depth) {
    return FIRST_TAB_ID
  }

  const block = $pos.node(1)
  if (block.type.name !== 'tab') {
    return FIRST_TAB_ID
  }

  return block.attrs.id
}

export const orderedTabs = (doc: PMNode): TabMatch[] =>
  tabsIn(doc)
    .map((tab, index) => ({ tab, index, order: tab.node.attrs.order ?? index }))
    .sort((a, b) => a.order - b.order || a.index - b.index)
    .map(({ tab }) => tab)

export function orderedHTML(doc: PMNode, firstLabel: string | null): string {
  const ordered = orderedTabs(doc)
  const blocks = firstTabBlocks(doc).map(({ node }) => node)
  let children: PMNode[] = ordered.map(({ node }) => node)
  const hasFirstTab = blocks.length > 0
  const isOwnTabNeeded = ordered.length > 0 || !!firstLabel
  if (hasFirstTab && isOwnTabNeeded) {
    const firstTabAttrs = {
      id: FIRST_TAB_HTML_ID,
      label: firstLabel ?? UNNAMED_TAB,
    }
    const firstTab = doc.type.schema.nodes.tab.create(firstTabAttrs, blocks)
    children.unshift(firstTab)
  } else {
    children = [...blocks, ...children]
  }

  const serializer = DOMSerializer.fromSchema(doc.type.schema)
  const wrapper = document.createElement('div')
  wrapper.appendChild(serializer.serializeFragment(Fragment.fromArray(children)))
  return wrapper.innerHTML
}

export const currentTabHTML = (editor: Editor): string => {
  const { state } = editor
  const activeTabId = editor.storage.tab?.activeTabId
  const serializer = DOMSerializer.fromSchema(state.schema)
  const wrapper = document.createElement('div')

  if (activeTabId === FIRST_TAB_ID) {
    const blocks = firstTabBlocks(state.doc).map(({ node }) => node)
    const blocksFragment = Fragment.from(blocks)
    const blocksDom = serializer.serializeFragment(blocksFragment)
    wrapper.appendChild(blocksDom)
    return wrapper.innerHTML
  }

  if (!activeTabId) {
    return editor.getHTML()
  }

  const tab = findTab(state.doc, activeTabId)
  if (!tab) {
    return editor.getHTML()
  }

  wrapper.appendChild(serializer.serializeNode(tab.node))
  return wrapper.innerHTML
}

const duplicateTabIds = (doc: PMNode): string[] => {
  const ids = tabsIn(doc).map(({ node }) => node.attrs.id)
  return ids.filter((id, index) => !id || ids.indexOf(id) < index)
}

export const TabsExtension = TabNode.extend({
  addStorage() {
    return {
      activeTabId: null,
    }
  },

  addOptions() {
    return {
      ydoc: null,
    }
  },

  addNodeView() {
    return VueNodeViewRenderer(TabView)
  },

  addProseMirrorPlugins() {
    const storage = this.storage

    function hideFirstTab(state: EditorState) {
      const activeTabId = storage.activeTabId
      if (!activeTabId || activeTabId === FIRST_TAB_ID) {
        return null
      }

      function hiddenDecoration({ node, pos }: TabMatch) {
        return Decoration.node(pos, pos + node.nodeSize, { style: 'display: none' })
      }

      const hiddenDecorations = firstTabBlocks(state.doc).map(hiddenDecoration)
      return DecorationSet.create(state.doc, hiddenDecorations)
    }

    const firstTabVisibility: PluginSpec<unknown> = {
      key: new PluginKey('firstTabVisibility'),
      props: { decorations: hideFirstTab },
    }

    return [
      new Plugin(firstTabVisibility),
      new Plugin({
        key: new PluginKey('tabIntegrity'),
        filterTransaction(tr, state) {
          if (!tr.docChanged) return true

          const added = duplicateTabIds(tr.doc)
          if (added.length <= duplicateTabIds(state.doc).length) return true

          console.error('Rejected transaction: duplicate tab ids', added, tr)
          return !!tr.getMeta(ySyncPluginKey)
        },
      }),
    ]
  },

  onBeforeCreate() {
    this.editor.getHTML = () => {
      const { state } = this.editor
      const label = firstTabLabel(state)
      return orderedHTML(state.doc, label)
    }
  },

  onCreate() {
    const meta = metaMap(this.editor.state)
    if (meta) {
      const announceRename = () =>
        this.editor.view.dom.dispatchEvent(new CustomEvent('tab-renamed'))
      meta.observe(announceRename)
      this.storage.stopAnnouncing = () => meta.unobserve(announceRename)
    }

    const selectFirstTab = () => {
      const tabs = listTabs(this.editor).map((tab) => tab.id)
      const linked = window.location.hash.slice(1)
      const active = this.storage.activeTabId
      const wanted = tabs.includes(linked) ? linked : tabs.includes(active) ? active : tabs[0]
      if (wanted && wanted !== active) {
        this.editor.commands.changeTab(wanted, false)
      }
    }

    selectFirstTab()
    this.editor.on('update', selectFirstTab)
  },

  onDestroy() {
    this.storage.stopAnnouncing?.()
    if (this.options.ydoc) {
      this.options.ydoc.off('sync', () => {})
    }
  },

  addCommands() {
    return {
      changeTab:
        (tabId: string, changed: boolean = true, focus: boolean = changed) =>
        ({ tr, dispatch }) => {
          if (this.editor.view.dom) {
            this.editor.view.dom.setAttribute('data-active-tab', tabId || '')
          }
          this.storage.activeTabId = tabId
          if (dispatch) {
            dispatch(tr)
          }

          if (focus) {
            this.editor.commands.focusTab(tabId)
          }
          if (changed) {
            window.history.replaceState(null, '', '#' + tabId)
          }
          this.editor.view.dom.dispatchEvent(
            new CustomEvent('tab-changed', {
              detail: { tabId },
            }),
          )
          return true
        },
      reorderTab:
        (tabId: string, newIndex: number) =>
        ({ tr, dispatch, state }) => {
          const tabs = orderedTabs(state.doc)
          const hasFirstTab = firstTabBlocks(state.doc).length > 0
          const firstTabSlot = hasFirstTab ? 1 : 0
          const tabSlot = newIndex - firstTabSlot
          const tabIndex = tabs.findIndex((t) => t.node.attrs.id === tabId)

          if (tabIndex === -1 || tabIndex === tabSlot) {
            return false
          }

          if (tabSlot < 0 || tabSlot >= tabs.length) {
            return false
          }

          if (!dispatch) {
            return true
          }

          const [moved] = tabs.splice(tabIndex, 1)
          tabs.splice(tabSlot, 0, moved)
          tabs.forEach(({ node, pos }, index) => {
            if (node.attrs.order !== index) {
              tr.setNodeMarkup(pos, undefined, { ...node.attrs, order: index })
            }
          })
          dispatch(tr)

          return true
        },
      focusTab: (tabId: string) => () => {
        setTimeout(() => {
          if (this.editor.isDestroyed) return
          const { doc } = this.editor.state
          const tab = tabId === FIRST_TAB_ID ? firstTabBlocks(doc)[0] : findTab(doc, tabId)
          if (tab) this.editor.commands.focus(tab.pos + 1)
        }, 0)
        return true
      },
      renameTab:
        (tabId: string, newLabel: string, refocus: boolean = true) =>
        ({ tr, dispatch, state }) => {
          if (tabId === FIRST_TAB_ID) {
            const meta = metaMap(state)
            if (!meta) {
              return false
            }

            if (!dispatch) {
              return true
            }

            meta.doc!.transact(() => meta.set(FIRST_TAB_LABEL, newLabel), this.name)
            if (refocus) {
              this.editor.commands.focusTab(tabId)
            }

            return true
          }

          const tab = findTab(state.doc, tabId)
          if (!tab) return false

          if (!dispatch) {
            return true
          }

          tr.setNodeMarkup(tab.pos, undefined, {
            ...tab.node.attrs,
            label: newLabel,
          })
          dispatch(tr)
          if (refocus) this.editor.commands.focusTab(tabId)
          return true
        },
      deleteTab:
        (tabId: string) =>
        ({ tr, dispatch, state }) => {
          if (!dispatch) return false

          if (tabId === FIRST_TAB_ID) {
            if (!tabsIn(state.doc).length) {
              return false
            }

            const blocks = firstTabBlocks(state.doc).reverse()
            for (const { node, pos } of blocks) {
              tr.delete(pos, pos + node.nodeSize)
            }
          } else {
            const tab = findTab(state.doc, tabId)
            if (!tab) {
              return false
            }

            tr.delete(tab.pos, tab.pos + tab.node.nodeSize)
          }
          dispatch(tr)

          if (this.storage.activeTabId === tabId) {
            const [nextTab] = listTabs(this.editor)
            let nextTabId: string | null = null
            if (nextTab) {
              nextTabId = nextTab.id
            }

            this.editor.commands.changeTab(nextTabId)
          }
          return true
        },
      createTab:
        (attrs: { id?: string; label?: string; order?: number } = {}) =>
        ({ tr, dispatch, state }) => {
          if (dispatch) {
            if (!attrs.id) attrs.id = randomId()
            if (!attrs.label) attrs.label = UNNAMED_TAB
            if (attrs.order === undefined) attrs.order = tabsIn(state.doc).length

            const paragraphType = this.editor.schema.nodes.paragraph
            const tab = this.editor.schema.nodes.tab.create(attrs, paragraphType.create())
            tr.insert(state.doc.content.size, tab)
            dispatch(tr)

            setTimeout(() => {
              if (this.editor.isDestroyed) return
              this.editor.commands.changeTab(attrs.id)
            }, 10)
          }
          return true
        },
    }
  },

  addKeyboardShortcuts() {
    return {
      'Mod-a': () => {
        const activeTabId = this.storage.activeTabId
        if (!activeTabId) return false

        const { state, view } = this.editor
        if (activeTabId === FIRST_TAB_ID) {
          const blocks = firstTabBlocks(state.doc)
          if (!tabsIn(state.doc).length || !blocks.length) {
            return false
          }

          const lastBlock = blocks[blocks.length - 1]
          const from = state.doc.resolve(blocks[0].pos)
          const to = state.doc.resolve(lastBlock.pos + lastBlock.node.nodeSize)
          const firstTabContent = TextSelection.between(from, to)
          view.dispatch(state.tr.setSelection(firstTabContent))
          return true
        }

        const tab = findTab(state.doc, activeTabId)
        if (!tab) return false

        view.dispatch(
          state.tr.setSelection(
            TextSelection.create(state.doc, tab.pos + 1, tab.pos + tab.node.nodeSize - 1),
          ),
        )
        return true
      },
      Backspace: () => {
        const { $to } = this.editor.state.selection
        if ($to.parent.type.name === 'tab' && $to.parent.content.size == 2) return true
      },
    }
  },
})

export function listTabs(editor: Editor): { id: string; label: string }[] {
  const { doc } = editor.state
  const tabs = orderedTabs(doc).map(({ node }) => ({
    id: node.attrs.id,
    label:
      node.attrs.label === UNNAMED_TAB ? nameFromContent(node.content.content) : node.attrs.label,
  }))
  const firstBlocks = firstTabBlocks(doc).map(({ node }) => node)
  if (!firstBlocks.length) return tabs

  const label = firstTabLabel(editor.state) ?? nameFromContent(firstBlocks)
  return [{ id: FIRST_TAB_ID, label }, ...tabs]
}
