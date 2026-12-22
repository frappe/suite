import { useKeyboardShortcut } from 'frappe-ui'
import { watch } from 'vue'

import { isMacPlatform as onMac, provideAreaShortcuts } from '@/platform/shortcuts'
import { translate as __ } from '@/platform/translation'

import { isTextField as isField } from '../../utils/text-field'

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
 *   insertRowsCols: () => void, deleteRowsCols: () => void,
 *   applyNumberFormat: (fmt: string) => void, pasteValues: () => void,
 *   clearFormatting: () => void, hideRows: () => void, hideCols: () => void,
 *   enterText: (text: string) => void,
 *   shortcutsOpen: import('vue').Ref<boolean>,
 *   focusNameBox?: () => void,
 *   setAlign?: (align: string) => void,
 *   applyBorder?: (preset: string) => void,
 *   unhideRows?: () => void, unhideCols?: () => void,
 *   pasteFormats?: () => void,
 *   addSheet?: () => void, print?: (what: string) => void,
 *   insertChart?: () => void,
 *   readOnly?: () => boolean,
 *   ownsKeyboard?: () => boolean,
 * }} actions
 */

const NUMBER_FORMAT_KEYS = {
  Digit1: 'number',
  Digit2: 'time',
  Digit3: 'date',
  Digit4: 'currency:USD:2',
  Digit5: 'percentage',
  Backquote: '',
}

const MENU_KEYS = [
  ['KeyF', 'file', () => __('Open the File menu')],
  ['KeyE', 'edit', () => __('Open the Edit menu')],
  ['KeyV', 'view', () => __('Open the View menu')],
  ['KeyI', 'insert', () => __('Open the Insert menu')],
  ['KeyO', 'format', () => __('Open the Format menu')],
  ['KeyD', 'data', () => __('Open the Data menu')],
]

function isFirefox() {
  return /Firefox\//.test(navigator.userAgent)
}

function menuKey(e) {
  const menu = MENU_KEYS.find(([code]) => code === e.code)?.[1]
  if (!menu || !e.altKey || e.metaKey) return null
  if (onMac()) return e.ctrlKey && !e.shiftKey ? menu : null
  if (e.ctrlKey) return null
  return e.shiftKey || !isFirefox() ? menu : null
}

function isTabMenuKey(e) {
  return e.code === 'KeyS' && e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey
}

const GRID_SHIFT_KEYS = {
  Digit9: (a) => a.unhideRows?.(),
  Digit0: (a) => a.unhideCols?.(),
}

function isMod(e) {
  return onMac() ? e.metaKey : e.ctrlKey
}

function isAltGr(e) {
  return !onMac() && !!e.getModifierState?.('AltGraph')
}

function isLetter(e, letter) {
  if (e.key?.toLowerCase() === letter) return true
  return onMac() && e.code === `Key${letter.toUpperCase()}`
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

function usesCtrlAlt(combo) {
  return typeof combo === 'string' && /\bAlt\b/.test(combo) && /\b(Mod|Ctrl)\b/.test(combo)
}

function leavingAltGr(shortcut) {
  if (!shortcut.handler || !usesCtrlAlt(shortcut.combo)) return shortcut
  const { handler, preventDefault } = shortcut
  return {
    ...shortcut,
    preventDefault: false,
    handler: (e) => {
      if (isAltGr(e)) return
      if (preventDefault !== false) e.preventDefault()
      handler(e)
    },
  }
}

function scopedTo(ownsKeyboard, shortcuts) {
  if (!ownsKeyboard) return shortcuts
  return shortcuts.map((shortcut) => ({
    ...shortcut,
    enabled: () =>
      ownsKeyboard() &&
      (typeof shortcut.enabled === 'function' ? shortcut.enabled() : shortcut.enabled !== false),
  }))
}

export function useShortcuts(actions) {
  const register = (shortcuts) =>
    useKeyboardShortcut(scopedTo(actions.ownsKeyboard, shortcuts.map(leavingAltGr)))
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
    setAlign,
    applyBorder,
    pasteFormats,
    switchSheetBy,
    addSheet,
    print,
    insertChart,
    openVersionHistory,
    openContextMenuAtCell,
    openMenu,
    openTabMenuByKey,
    readOnly = () => false,
  } = actions

  const notReadOnly = () => !readOnly()

  function _isInInput() {
    const ae = document.activeElement
    return ae?.tagName === 'INPUT' && ae !== formulaInputEl?.()
  }

  function whileEditing(run, { typesOnMac = false, typed = null } = {}) {
    return {
      allowInInput: true,
      preventDefault: false,
      handler: (e) => {
        const t = e.target
        if (typed && !typed.includes(e.key)) return
        const inEditor = !!t && t === cellEditorEl?.()
        if (isField(t) && !inEditor) return
        if (inEditor && typesOnMac && onMac()) return
        e.preventDefault()
        run()
      },
    }
  }

  function cellStyle(style) {
    return whileEditing(() => toggleFmt(style))
  }

  function openContextMenuAtFocus() {
    const tab = document.activeElement?.closest?.('[data-sheet-tab]')
    if (tab && openTabMenuByKey) openTabMenuByKey(tab)
    else openContextMenuAtCell?.()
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

  register([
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
      enabled: () => !onMac(),
      handler: openFind,
    },
    {
      combo: 'Mod+Shift+H',
      description: 'Find & replace',
      group: 'View',
      allowInInput: true,
      handler: openFind,
    },
    {
      combo: 'Ctrl+G',
      description: __('Go to a cell or range'),
      group: 'Navigation',
      enabled: onMac,
      handler: () => focusNameBox?.(),
    },
    {
      combo: 'Mod+J',
      description: __('Go to a cell or range'),
      group: 'Navigation',
      handler: () => focusNameBox?.(),
    },
    {
      combo: 'Mod+Backtick',
      description: 'Show formulas',
      group: 'View',
      enabled: () => !onMac(),
      handler: toggleShowFormulas,
    },
    {
      combo: 'Ctrl+Backtick',
      description: 'Show formulas',
      group: 'View',
      enabled: onMac,
      handler: toggleShowFormulas,
    },
    { combo: 'Mod+P', description: __('Print'), group: 'View', handler: () => print?.('sheet') },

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
      description: __('Repeat last action, or toggle $ in a formula'),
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
      combo: 'Mod+Shift+V',
      description: 'Paste values only',
      group: 'Editing',
      enabled: notReadOnly,
      handler: () => pasteValues?.(),
    },
    {
      combo: 'Shift+F11',
      description: __('Insert a sheet'),
      group: 'Editing',
      enabled: notReadOnly,
      handler: () => addSheet?.(),
    },
    {
      combo: 'Alt+F1',
      description: __('Insert a chart'),
      group: 'Editing',
      enabled: notReadOnly,
      handler: () => insertChart?.(),
    },
    {
      combo: 'Mod+K',
      description: __('Insert hyperlink (on the grid)'),
      group: 'Editing',
      enabled: () => isPanelOpen && notReadOnly(),
      preventDefault: false,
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
      description: __('Next sheet'),
      group: 'Navigation',
      handler: () => switchSheetBy?.(1),
    },
    {
      combo: 'Alt+ArrowUp',
      description: __('Previous sheet'),
      group: 'Navigation',
      handler: () => switchSheetBy?.(-1),
    },
    {
      combo: 'Mod+Shift+PageDown',
      description: __('Next sheet'),
      group: 'Navigation',
      enabled: onMac,
      handler: () => switchSheetBy?.(1),
    },
    {
      combo: 'Mod+Shift+PageUp',
      description: __('Previous sheet'),
      group: 'Navigation',
      enabled: onMac,
      handler: () => switchSheetBy?.(-1),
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
      combo: 'Mod+Alt+Shift+Semicolon',
      description: __('Insert the date and time'),
      group: 'Editing',
      enabled: notReadOnly,
      preventDefault: false,
      handler: (e) => {
        if (!onMac() && ![':', ';'].includes(e.key)) return
        e.preventDefault()
        enterText(`${today()} ${timeNow()}`)
      },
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
      enabled: () => notReadOnly() && onMac(),
      ...cellStyle('strikethrough'),
    },
    {
      combo: 'Mod+Backslash',
      description: __('Clear formatting'),
      group: 'Formatting',
      enabled: notReadOnly,
      ...whileEditing(() => clearFormatting(), { typed: ['\\'] }),
    },
    {
      combo: 'Mod+Shift+Backslash',
      description: __('Open the context menu'),
      group: 'Editing',
      preventDefault: false,
      handler: (e) => {
        if (!['|', '\\'].includes(e.key)) return
        e.preventDefault()
        openContextMenuAtFocus()
      },
    },
    {
      combo: 'Shift+F10',
      description: __('Open the context menu'),
      group: 'Editing',
      handler: openContextMenuAtFocus,
    },
    {
      combo: 'Alt+Shift+Digit5',
      description: 'Strikethrough',
      group: 'Formatting',
      enabled: () => notReadOnly() && !onMac(),
      ...whileEditing(() => toggleFmt('strikethrough'), { typesOnMac: true }),
    },
    ...[
      ['L', 'left', __('Align left')],
      ['E', 'center', __('Align center')],
      ['R', 'right', __('Align right')],
    ].map(([letter, align, description]) => ({
      combo: `Mod+Shift+${letter}`,
      description,
      group: 'Formatting',
      enabled: notReadOnly,
      ...whileEditing(() => setAlign?.(align)),
    })),
    ...[
      ['Alt+Shift+Digit1', 'top', __('Top border')],
      ['Alt+Shift+Digit2', 'right', __('Right border')],
      ['Alt+Shift+Digit3', 'bottom', __('Bottom border')],
      ['Alt+Shift+Digit4', 'left', __('Left border')],
      ['Alt+Shift+Digit7', 'outside', __('Outer border')],
      ['Mod+Shift+Digit7', 'outside', __('Outer border')],
      ['Alt+Shift+Digit6', 'none', __('Remove borders')],
    ].map(([combo, preset, description]) => ({
      combo,
      description,
      group: 'Formatting',
      enabled: notReadOnly,
      ...whileEditing(() => applyBorder?.(preset), { typesOnMac: combo.startsWith('Alt') }),
    })),

    { combo: 'Mod+S', description: 'Save', group: 'View', handler: onSave },
  ])

  register([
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
    { combo: 'Home', description: __('Start of row'), group: 'Navigation', preventDefault: false },
    { combo: 'End', description: __('End of row'), group: 'Navigation', preventDefault: false },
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
    {
      combo: 'Mod+Backspace',
      description: __('Scroll to the active cell'),
      group: 'Navigation',
      preventDefault: false,
    },

    { combo: 'Shift+Space', description: 'Select row', group: 'Selection', preventDefault: false },
    {
      combo: 'Ctrl+Space',
      description: 'Select column',
      group: 'Selection',
      preventDefault: false,
    },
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
      description: __('Open the link in a cell, or start a new line while editing'),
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
      combo: 'Shift+Delete',
      description: __('Cut'),
      group: 'Editing',
      enabled: () => notReadOnly() && !onMac(),
      preventDefault: false,
    },
    {
      combo: 'Ctrl+Insert',
      description: __('Copy'),
      group: 'Editing',
      enabled: () => !onMac(),
      preventDefault: false,
    },
    {
      combo: 'Shift+Insert',
      description: __('Paste'),
      group: 'Editing',
      enabled: () => notReadOnly() && !onMac(),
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
      combo: 'Mod+Shift+Digit9',
      description: __('Unhide rows'),
      group: 'Editing',
      enabled: notReadOnly,
      preventDefault: false,
    },
    {
      combo: 'Mod+Shift+Digit0',
      description: __('Unhide columns'),
      group: 'Editing',
      enabled: notReadOnly,
      preventDefault: false,
    },
    {
      combo: 'Mod+Alt+Shift+H',
      description: __('Version history'),
      group: 'View',
      enabled: () => !!openVersionHistory,
      preventDefault: false,
    },
    ...MENU_KEYS.flatMap(([code, , describe]) => {
      const letter = code.slice(3)
      const combos = onMac()
        ? [`Ctrl+Alt+${letter}`]
        : isFirefox()
          ? [`Alt+Shift+${letter}`]
          : [`Alt+${letter}`, `Alt+Shift+${letter}`]
      const description = describe()
      return combos.map((combo) => ({
        combo,
        description,
        group: 'View',
        enabled: () => !!openMenu,
        preventDefault: false,
      }))
    }),
    {
      combo: 'Alt+Shift+S',
      description: __('Open the sheet tab menu'),
      group: 'View',
      enabled: () => !!openTabMenuByKey,
      preventDefault: false,
    },
    {
      combo: 'Mod+Alt+M',
      description: 'Add / edit note',
      group: 'Editing',
      enabled: notReadOnly,
      preventDefault: false,
    },
    {
      combo: 'Mod+Alt+V',
      description: __('Paste formats only'),
      group: 'Editing',
      enabled: notReadOnly,
      preventDefault: false,
    },
    {
      combo: () => (onMac() ? 'Mod+Ctrl+R' : 'Mod+Alt+R'),
      description: 'Quick filter on column',
      group: 'Editing',
      enabled: notReadOnly,
      preventDefault: false,
    },
    {
      combo: 'Ctrl+Shift+Digit1',
      description: 'Format as number',
      group: 'Formatting',
      enabled: notReadOnly,
      preventDefault: false,
    },
    {
      combo: 'Ctrl+Shift+Digit2',
      description: 'Format as time',
      group: 'Formatting',
      enabled: notReadOnly,
      preventDefault: false,
    },
    {
      combo: 'Ctrl+Shift+Digit3',
      description: 'Format as date',
      group: 'Formatting',
      enabled: notReadOnly,
      preventDefault: false,
    },
    {
      combo: 'Ctrl+Shift+Digit4',
      description: 'Format as currency',
      group: 'Formatting',
      enabled: notReadOnly,
      preventDefault: false,
    },
    {
      combo: 'Ctrl+Shift+Digit5',
      description: 'Format as percent',
      group: 'Formatting',
      enabled: notReadOnly,
      preventDefault: false,
    },
    {
      combo: 'Ctrl+Shift+Backtick',
      description: __('Format as automatic'),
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

    if (inInput || isAltGr(e)) return
    const menu = menuKey(e)
    if (menu) {
      if (openMenu?.(menu)) e.preventDefault()
      return
    }
    if (isTabMenuKey(e) && !isField(e.target)) {
      if (!openTabMenuByKey) return
      e.preventDefault()
      openTabMenuByKey(null)
      return
    }
    const mod = isMod(e)

    if (mod && e.altKey && e.shiftKey && isLetter(e, 'h') && !isField(e.target)) {
      if (!openVersionHistory) return
      e.preventDefault()
      openVersionHistory()
      return
    }
    if (readOnly()) return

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
    if (e.ctrlKey && !e.metaKey && e.shiftKey && !e.altKey && e.code in NUMBER_FORMAT_KEYS) {
      e.preventDefault()
      applyNumberFormat?.(NUMBER_FORMAT_KEYS[e.code])
      return
    }
    if (isField(e.target) || e.shiftKey) return
    const run = optionLetterAction(e)
    if (!run) return
    e.preventDefault()
    run()
  }

  function optionLetterAction(e) {
    if (e.metaKey && e.ctrlKey && !e.altKey && isLetter(e, 'r')) return openQuickFilterForActive
    if (!isMod(e) || !e.altKey) return null
    if (isLetter(e, 'm')) return openCommentPanel
    if (isLetter(e, 'v')) return () => pasteFormats?.()
    if (isLetter(e, 'r') && !onMac()) return openQuickFilterForActive
    return null
  }

  function onGridKey(e) {
    if (readOnly()) return
    if (!isMod(e) || e.altKey) return
    const excel = e.shiftKey ? GRID_SHIFT_KEYS[e.code] : null
    if (excel) {
      e.preventDefault()
      excel(actions)
      return
    }
    if (e.shiftKey || e.key.toLowerCase() !== 'k') return
    e.preventDefault()
    e.stopPropagation()
    openHyperlinkDialog()
  }

  return { onGlobalKey, onGridKey }
}
