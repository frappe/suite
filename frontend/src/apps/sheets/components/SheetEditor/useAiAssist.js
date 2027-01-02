import { onScopeDispose, ref } from 'vue'

import { api, client } from '@/api'
import { useRootStore } from '@/stores/root'

import { cellId } from '../../utils/cells.js'

export function useAiAssist({
  getGrid,
  getDocName,
  currentSheet,
  history,
  isDirty,
  syncFlags,
  undo,
  refreshActiveFormat,
  readRect,
  readIds: _readIds,
  writeInputs: _writeInputs,
  cellSilentlyProtected: _cellSilentlyProtected,
  flashProtected: _flashProtected,
  refitRowsFor,
  dateOrder = () => 'mdy',
}) {
  const aiEnabled = ref(!!window.frappe?.boot?.ai_assist_enabled)
  const askOpen = ref(false)
  const askBusy = ref(false)
  const askError = ref('')
  const askAnswer = ref('')
  /** @type {import('vue').Ref<{ count: number } | null>} */
  const aiPending = ref(null)
  const askSelectionLabel = ref('')

  function onAiSettingsSaved(s) {
    const isMock = ['mock', 'demo'].includes(
      String(s?.model || '')
        .trim()
        .toLowerCase(),
    )
    const on = !!(s?.enabled && (s?.keyIsSet || isMock))
    if (window.frappe?.boot) window.frappe.boot.ai_assist_enabled = on
    aiEnabled.value = on
  }
  function openAskBar() {
    askError.value = ''
    askAnswer.value = ''
    aiPending.value = null
    askSelectionLabel.value = getGrid()?.getActiveCell?.() || ''
    askOpen.value = true
  }
  function closeAskBar() {
    askOpen.value = false
    askError.value = ''
    askAnswer.value = ''
    aiPending.value = null
  }
  const CONTEXT_ROWS = 26
  const CONTEXT_COLS = 41
  async function _contextCells(sn) {
    const rect = { r0: 0, c0: 0, r1: CONTEXT_ROWS - 1, c1: CONTEXT_COLS - 1 }
    const { inputs, displays } = await readRect(sn, rect)
    const cells = {}
    inputs.forEach((row, r) =>
      row.forEach((input, c) => {
        const value = String(input ?? '').startsWith('=') ? displays[r]?.[c] : input
        if (value != null && value !== '') cells[cellId(r, c)] = String(value)
      }),
    )
    return cells
  }

  async function onAskSubmit(promptText) {
    askError.value = ''
    askAnswer.value = ''
    aiPending.value = null
    askBusy.value = true
    try {
      const sel = getGrid()?.getSelection?.() || {
        r0: 0,
        c0: 0,
        r1: 0,
        c1: 0,
      }
      const selection = JSON.stringify({
        sheet: currentSheet.value,
        r0: sel.r0,
        c0: sel.c0,
        r1: sel.r1,
        c1: sel.c1,
        active: getGrid()?.getActiveCell?.() || '',
      })
      const res = await client.query(api.sheets.assistant.ask, {
        name: getDocName(),
        prompt: promptText,
        selection,
        cells: JSON.stringify(await _contextCells(currentSheet.value)),
        date_order: dateOrder(),
      })
      const actions = Array.isArray(res?.actions) ? res.actions : []
      const answers = actions.filter((a) => a.type === 'answer')
      if (answers.length) askAnswer.value = answers.map((a) => a.text).join('\n\n')
      const applied = await _applyAiActions(actions)
      if (applied > 0)
        aiPending.value = {
          count: applied,
        }
      else if (!answers.length) askAnswer.value = 'No changes suggested for that.'
    } catch (e) {
      askError.value = e && e.message ? String(e.message) : 'Something went wrong'
    } finally {
      askBusy.value = false
    }
  }

  async function _applyAiActions(actions) {
    const sn = currentSheet.value
    let setCells = actions.filter((a) => a.type === 'setCell')
    const allowed = setCells.filter((a) => !_cellSilentlyProtected(a.cell, sn))
    if (allowed.length !== setCells.length) _flashProtected(sn)
    setCells = allowed
    if (!setCells.length) return 0
    const before = {}
    const after = {}
    Object.assign(
      before,
      await _readIds(
        setCells.map((a) => a.cell),
        sn,
      ),
    )
    for (const a of setCells) after[a.cell] = String(a.formula ?? '')
    _writeInputs(sn, after)
    const refs = setCells.map((a) => a.cell)
    const rowH = refitRowsFor?.(sn, after)

    history.pushOp({
      opType: 'ai_assist',
      subSheet: sn,
      cellRefs: refs,
      before,
      after,
      ...(rowH && { beforeRowH: rowH.before, afterRowH: rowH.after }),
    })
    getGrid()?.render()
    refreshActiveFormat()
    syncFlags()
    isDirty.value = true
    return refs.length
  }
  function onAskKeep() {
    closeAskBar()
  }
  function onAskUndo() {
    undo()
    aiPending.value = null
  }

  const aiSettingsOpen = ref(false)
  const unregisterPaletteGroups = useRootStore().registerPaletteGroups(
    'sheets-editor-settings',
    () => {
      if (!window.frappe?.boot?.ai_assist_can_configure) return []
      return [
        {
          commands: [
            {
              id: 'sheets-settings',
              label: 'AI settings',
              icon: 'lucide-cpu',
              keywords: ['AI', 'assist', 'configure'],
              run: () => (aiSettingsOpen.value = true),
            },
          ],
        },
      ]
    },
  )
  onScopeDispose(unregisterPaletteGroups)

  return {
    aiEnabled,
    askOpen,
    askBusy,
    askError,
    askAnswer,
    aiPending,
    askSelectionLabel,
    aiSettingsOpen,
    onAiSettingsSaved,
    openAskBar,
    closeAskBar,
    onAskSubmit,
    onAskKeep,
    onAskUndo,
  }
}
