import { useKeyboardShortcut } from 'frappe-ui'
import { watch } from 'vue'

import { provideAreaShortcuts } from '@/platform/shortcuts'
import { translate as __ } from '@/platform/translation'

/**
 * Keyboard shortcut dispatch for SheetEditor.
 *
 * App-level shortcuts are registered through frappe-ui's `useKeyboardShortcut` registry
 * so they are the single source of truth for the `<KeyboardShortcutsDialog>` — the
 * shortcut description lives next to its handler, so the help dialog can never
 * drift. Grid navigation/edit shortcuts stay in the canvas (they need the canvas
 * element + edit-mode state); they're registered here as *display-only* entries
 * (no handler, `preventDefault: false`) purely so the modal lists them too.
 *
 * A small residual `onGlobalKey` handles the shortcuts frappe-ui's `e.key`
 * matcher cannot: the context-sensitive Escape cascade, and the `e.code`-based
 * combos (macOS rewrites Alt+= → ≠ and Shift+<digit> → a symbol).
 *
 * @param {{
 *   formulaInputEl: () => HTMLElement | null,
 *   cellEditorEl?: () => HTMLElement | null,
 *   undo: () => void, redo: () => void, onSave: () => void,
 *   toggleFmt: (fmt: string) => void, repeatLast: () => void,
 *   toggleShowFormulas: () => void,
 *   showFindReplace: import('vue').Ref<boolean>,
 *   openHyperlinkDialog: () => void,
 *   openCommentPanel: () => void, openQuickFilterForActive: () => void,
 *   contextMenu: { open: boolean }, tabMenu: { open: boolean },
 *   commentPanel: { open: boolean },
 *   dropdownPanel: { open: boolean },
 *   splitText: { open: boolean },
 *   revertSplitPreview: () => void, closeSplit: () => void,
 *   clipboard: { hasData: () => boolean, clear: () => void },
 *   clipboardHas: import('vue').Ref<boolean>,
 *   setMarchingAnts: (v: null) => void,
 *   fillDown: () => void, fillRight: () => void,
 *   runSmartFill: () => void,
 *   insertRowsCols: () => void, deleteRowsCols: () => void,
 *   applyNumberFormat: (fmt: string) => void, pasteValues: () => void,
 *   clearFormatting: () => void, hideRows: () => void, hideCols: () => void,
 *   enterText: (text: string) => void,
 *   shortcutsOpen: import('vue').Ref<boolean>,
 *   focusNameBox?: () => void,
 *   readOnly?: () => boolean,
 * }} actions
 */

const NUMBER_FORMAT_KEYS = {
  Digit1: 'number',
  Digit2: 'time',
  Digit3: 'date',
  Digit4: 'currency:USD:2',
  Digit5: 'percentage',
}

const twoDigits = (n) => String(n).padStart(2, '0')

function today() {
  const now = new Date()
  return [now.getFullYear(), twoDigits(now.getMonth() + 1), twoDigits(now.getDate())].join('-')
}

function timeNow() {
  const now = new Date()
  return `${twoDigits(now.getHours())}:${twoDigits(now.getMinutes())}`
}

function whenTyped(characters, run) {
  return {
    preventDefault: false,
    handler: (e) => {
      if (!characters.includes(e.key)) return
      e.preventDefault()
      run()
    },
  }
}

export function useShortcuts(actions) {
  const {
    formulaInputEl,
    cellEditorEl,
    undo,
    redo,
    onSave,
    toggleFmt,
    repeatLast,
    toggleShowFormulas,
    showFindReplace,
    openFindReplace,
    openHyperlinkDialog,
    openCommentPanel,
    openQuickFilterForActive,
    contextMenu,
    tabMenu,
    commentPanel,
    dropdownPanel,
    splitText,
    revertSplitPreview,
    closeSplit,
    clipboard,
    clipboardHas,
    setMarchingAnts,
    fillDown,
    fillRight,
    runSmartFill,
    insertRowsCols,
    deleteRowsCols,
    applyNumberFormat,
    pasteValues,
    clearFormatting,
    hideRows,
    hideCols,
    enterText,
    shortcutsOpen,
    focusNameBox,
    readOnly = () => false,
  } = actions

  const notReadOnly = () => !readOnly()

  function _isInInput() {
    const ae = document.activeElement
    return ae?.tagName === 'INPUT' && ae !== formulaInputEl?.()
  }

  function cellStyle(style) {
    return {
      allowInInput: true,
      preventDefault: false,
      handler: (e) => {
        const t = e.target
        const isField = t?.isContentEditable || t?.tagName === 'INPUT' || t?.tagName === 'TEXTAREA'
        if (isField && t !== cellEditorEl?.()) return
        e.preventDefault()
        toggleFmt(style)
      },
    }
  }

  function openFind() {
    document.activeElement?.blur?.()
    if (openFindReplace) openFindReplace()
    else if (showFindReplace) showFindReplace.value = true
  }

  function openShortcuts() {
    shortcutsOpen.value = true
  }

  provideAreaShortcuts(openShortcuts)

  let isPanelOpen = shortcutsOpen.value
  watch(shortcutsOpen, (open) => (isPanelOpen = open), { flush: 'sync' })

  useKeyboardShortcut([
    {
      combo: 'Mod+Slash',
      description: __('View shortcuts'),
      group: 'Suite',
      allowInInput: true,
      ...whenTyped(['/'], openShortcuts),
    },
    {
      combo: 'Shift+Slash',
      description: __('View shortcuts'),
      group: 'Suite',
      enabled: () => !isPanelOpen,
      preventDefault: false,
      handler: (e) => {
        if (e.defaultPrevented) return
        e.preventDefault()
        openShortcuts()
      },
    },

    {
      combo: 'Mod+F',
      description: 'Find & replace',
      group: 'View',
      allowInInput: true,
      handler: openFind,
    },
    {
      combo: 'Mod+H',
      description: 'Find & replace',
      group: 'View',
      allowInInput: true,
      handler: openFind,
    },
    {
      combo: 'Mod+G',
      description: __('Go to a cell or range'),
      group: 'Navigation',
      handler: () => focusNameBox?.(),
    },
    {
      combo: 'Mod+Backtick',
      description: 'Show formulas',
      group: 'View',
      handler: toggleShowFormulas,
    },

    { combo: 'Mod+Z', description: 'Undo', group: 'Editing', enabled: notReadOnly, handler: undo },
    {
      combo: 'Mod+Shift+Z',
      description: 'Redo',
      group: 'Editing',
      enabled: notReadOnly,
      handler: redo,
    },
    { combo: 'Mod+Y', description: 'Redo', group: 'Editing', enabled: notReadOnly, handler: redo },
    {
      combo: 'F4',
      description: 'Repeat last action',
      group: 'Editing',
      enabled: notReadOnly,
      handler: repeatLast,
    },
    {
      combo: 'Mod+D',
      description: 'Fill down',
      group: 'Editing',
      enabled: notReadOnly,
      handler: fillDown,
    },
    {
      combo: 'Mod+R',
      description: 'Fill right',
      group: 'Editing',
      enabled: notReadOnly,
      handler: fillRight,
    },
    {
      combo: 'Mod+E',
      description: 'Smart Fill from examples',
      group: 'Editing',
      enabled: notReadOnly,
      handler: () => runSmartFill?.(),
    },
    {
      combo: 'Mod+Shift+V',
      description: 'Paste values only',
      group: 'Editing',
      enabled: notReadOnly,
      handler: () => pasteValues?.(),
    },
    {
      combo: 'Mod+L',
      description: 'Insert hyperlink',
      group: 'Editing',
      enabled: notReadOnly,
      handler: openHyperlinkDialog,
    },
    {
      combo: 'Shift+F2',
      description: 'Add / edit note',
      group: 'Editing',
      enabled: notReadOnly,
      handler: openCommentPanel,
    },
    {
      combo: 'Alt+ArrowDown',
      description: 'Quick filter on column',
      group: 'Editing',
      enabled: notReadOnly,
      handler: openQuickFilterForActive,
    },
    {
      combo: 'Mod+Shift+Equal',
      description: __('Insert rows / columns'),
      group: 'Editing',
      enabled: notReadOnly,
      ...whenTyped(['+', '='], () => insertRowsCols()),
    },
    {
      combo: 'Mod+Semicolon',
      description: __("Insert today's date"),
      group: 'Editing',
      enabled: notReadOnly,
      ...whenTyped([';'], () => enterText(today())),
    },
    {
      combo: 'Mod+Shift+Semicolon',
      description: __('Insert the time'),
      group: 'Editing',
      enabled: notReadOnly,
      ...whenTyped([':', ';'], () => enterText(timeNow())),
    },
    {
      combo: 'Mod+Alt+Digit9',
      description: __('Hide rows'),
      group: 'Editing',
      enabled: notReadOnly,
      handler: () => hideRows(),
    },
    {
      combo: 'Mod+Alt+Digit0',
      description: __('Hide columns'),
      group: 'Editing',
      enabled: notReadOnly,
      handler: () => hideCols(),
    },

    {
      combo: 'Mod+B',
      description: 'Bold',
      group: 'Formatting',
      enabled: notReadOnly,
      ...cellStyle('bold'),
    },
    {
      combo: 'Mod+I',
      description: 'Italic',
      group: 'Formatting',
      enabled: notReadOnly,
      ...cellStyle('italic'),
    },
    {
      combo: 'Mod+U',
      description: 'Underline',
      group: 'Formatting',
      enabled: notReadOnly,
      ...cellStyle('underline'),
    },
    {
      combo: 'Mod+Shift+X',
      description: 'Strikethrough',
      group: 'Formatting',
      enabled: notReadOnly,
      handler: () => toggleFmt('strikethrough'),
    },
    {
      combo: 'Mod+Backslash',
      description: __('Clear formatting'),
      group: 'Formatting',
      enabled: notReadOnly,
      ...whenTyped(['\\'], () => clearFormatting()),
    },

    { combo: 'Mod+S', description: 'Save', group: 'View', handler: onSave },
  ])

  useKeyboardShortcut([
    { combo: 'ArrowUp', description: 'Move selection', group: 'Navigation', preventDefault: false },
    {
      combo: 'ArrowDown',
      description: 'Move selection',
      group: 'Navigation',
      preventDefault: false,
    },
    {
      combo: 'ArrowLeft',
      description: 'Move selection',
      group: 'Navigation',
      preventDefault: false,
    },
    {
      combo: 'ArrowRight',
      description: 'Move selection',
      group: 'Navigation',
      preventDefault: false,
    },
    {
      combo: 'Shift+ArrowRight',
      description: 'Extend selection',
      group: 'Navigation',
      preventDefault: false,
    },
    {
      combo: 'Mod+ArrowLeft',
      description: 'Jump to data-region edge',
      group: 'Navigation',
      preventDefault: false,
    },
    {
      combo: 'Mod+Home',
      description: 'Jump to start / end',
      group: 'Navigation',
      preventDefault: false,
    },
    {
      combo: 'Mod+End',
      description: 'Jump to start / end',
      group: 'Navigation',
      preventDefault: false,
    },
    {
      combo: 'PageDown',
      description: 'Scroll one screen',
      group: 'Navigation',
      preventDefault: false,
    },
    {
      combo: 'PageUp',
      description: 'Scroll one screen',
      group: 'Navigation',
      preventDefault: false,
    },

    { combo: 'Shift+Space', description: 'Select row', group: 'Selection', preventDefault: false },
    { combo: 'Mod+Space', description: 'Select column', group: 'Selection', preventDefault: false },
    { combo: 'Mod+A', description: 'Select data / all', group: 'Selection', preventDefault: false },
    {
      combo: 'Mod+Shift+Space',
      description: 'Select entire sheet',
      group: 'Selection',
      preventDefault: false,
    },

    { combo: 'F2', description: 'Edit cell', group: 'Editing', preventDefault: false },
    { combo: 'Delete', description: 'Clear cell', group: 'Editing', preventDefault: false },
    { combo: 'Backspace', description: 'Clear cell', group: 'Editing', preventDefault: false },
    {
      combo: 'Enter',
      description: 'Edit cell / commit + move down',
      group: 'Editing',
      preventDefault: false,
    },
    { combo: 'Tab', description: 'Commit + move right', group: 'Editing', preventDefault: false },
    {
      combo: 'Alt+Enter',
      description: 'New line in cell',
      group: 'Editing',
      enabled: notReadOnly,
      preventDefault: false,
    },
    { combo: 'Mod+C', description: 'Copy', group: 'Editing', preventDefault: false },
    {
      combo: 'Mod+X',
      description: 'Cut',
      group: 'Editing',
      enabled: notReadOnly,
      preventDefault: false,
    },
    {
      combo: 'Mod+V',
      description: 'Paste',
      group: 'Editing',
      enabled: notReadOnly,
      preventDefault: false,
    },
    {
      combo: 'Mod+Alt+Equal',
      description: __('Insert rows / columns'),
      group: 'Editing',
      enabled: notReadOnly,
      preventDefault: false,
    },
    {
      combo: 'Mod+Alt+Minus',
      description: 'Delete rows / columns',
      group: 'Editing',
      enabled: notReadOnly,
      preventDefault: false,
    },

    {
      combo: 'Mod+Shift+Digit1',
      description: 'Format as number',
      group: 'Formatting',
      enabled: notReadOnly,
      preventDefault: false,
    },
    {
      combo: 'Mod+Shift+Digit2',
      description: 'Format as time',
      group: 'Formatting',
      enabled: notReadOnly,
      preventDefault: false,
    },
    {
      combo: 'Mod+Shift+Digit3',
      description: 'Format as date',
      group: 'Formatting',
      enabled: notReadOnly,
      preventDefault: false,
    },
    {
      combo: 'Mod+Shift+Digit4',
      description: 'Format as currency',
      group: 'Formatting',
      enabled: notReadOnly,
      preventDefault: false,
    },
    {
      combo: 'Mod+Shift+Digit5',
      description: 'Format as percent',
      group: 'Formatting',
      enabled: notReadOnly,
      preventDefault: false,
    },
  ])

  function onGlobalKey(e) {
    const inInput = _isInInput()

    if (e.key === 'Escape' && !inInput) {
      if (contextMenu.open || tabMenu.open) {
        contextMenu.open = false
        tabMenu.open = false
        return
      }
      if (commentPanel.open) {
        commentPanel.open = false
        return
      }
      if (dropdownPanel.open) {
        dropdownPanel.open = false
        return
      }
      if (splitText.open) {
        revertSplitPreview()
        closeSplit()
        return
      }
      if (clipboard.hasData()) {
        if (clipboard.getMode?.() !== 'copy') {
          clipboard.clear()
          clipboardHas.value = false
        }
        setMarchingAnts(null)
        return
      }
      return
    }

    if (readOnly() || inInput) return
    const mod = e.metaKey || e.ctrlKey

    if (mod && e.altKey && e.code === 'Equal') {
      e.preventDefault()
      insertRowsCols?.()
      return
    }
    if (mod && e.altKey && e.code === 'Minus') {
      e.preventDefault()
      deleteRowsCols?.()
      return
    }
    if (mod && e.shiftKey && NUMBER_FORMAT_KEYS[e.code]) {
      e.preventDefault()
      applyNumberFormat?.(NUMBER_FORMAT_KEYS[e.code])
      return
    }
  }

  function onGridKey(e) {
    if (readOnly()) return
    if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'k') return
    e.preventDefault()
    e.stopPropagation()
    openHyperlinkDialog()
  }

  return { onGlobalKey, onGridKey }
}
