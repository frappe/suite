import { ref } from 'vue'

export function useSheetTabs({
  names,
  run,
  currentSheet,
  formats,
  extras = /** @type {object[]} */ ([]),
  getGrid,
  activeCell,
  showInput,
  refreshActiveFormat,
  onSwitch,
  isLoading,
  shareCursor,
  returnTo,
  settled,
}) {
  const sheetNames = ref(names())
  const _added = new Set()

  const _viewBySheet = {}

  function _captureCurrentView() {
    const cs = currentSheet.value
    if (!cs || !sheetNames.value.includes(cs)) return
    const snap = getGrid()?.viewSnapshot?.()
    if (snap) _viewBySheet[cs] = snap
  }

  function _applyViewFor(name, opts) {
    const grid = getGrid()
    if (!grid) return
    grid.viewRestore?.(_viewBySheet[name] || {}, opts)
  }

  function _selection() {
    return JSON.stringify(getGrid()?.getSelection?.() ?? null)
  }

  function _isMoved() {
    const { r0, c0, r1, c1 } = getGrid()?.getSelection?.() ?? {}
    return !!(r0 || c0 || r1 || c1)
  }

  function switchSheet(name, { preserveEdit = false } = {}) {
    _captureCurrentView()
    getGrid()?.clearAll({ keepEdit: preserveEdit })
    currentSheet.value = name
    const isKeeping = !preserveEdit && !!isLoading?.()
    const was = _selection()
    _applyViewFor(name, isKeeping ? { sameSheet: true } : undefined)
    if (!preserveEdit) {
      const kept = isKeeping ? getGrid()?.getActiveCell() : null
      activeCell.value = kept || 'A1'
      showInput(kept || 'A1')
      if (!kept) getGrid()?.moveTo(0, 0)
    }
    refreshActiveFormat()
    onSwitch?.()
    if (isKeeping && _selection() === was && _isMoved()) shareCursor?.()
  }

  function _freeName(name, from) {
    const taken = new Set(sheetNames.value)
    let n = from
    while (taken.has(name(n))) n++
    return name(n)
  }

  function _keepUntilSettled(name) {
    if (!settled) return
    _added.add(name)
    void settled().then(() => {
      _added.delete(name)
      syncNames()
    })
  }

  function addSheet(name) {
    name = name || _freeName((n) => `Sheet${n}`, sheetNames.value.length + 1)
    run('addSheet', { name })
    sheetNames.value = [...sheetNames.value, name]
    switchSheet(name)
    _keepUntilSettled(name)
    return name
  }

  function renameSheet(oldName, newName) {
    newName = (newName || '').trim()
    if (!newName || !sheetNames.value.includes(oldName)) return false
    if (newName === oldName) return true
    if (sheetNames.value.includes(newName)) return false
    run('renameSheet', { sheet: oldName, name: newName })
    if (_viewBySheet[oldName] != null) {
      _viewBySheet[newName] = _viewBySheet[oldName]
      delete _viewBySheet[oldName]
    }
    formats?.renameSheet(oldName, newName)
    extras.forEach((e) => e?.renameSheet?.(oldName, newName))
    sheetNames.value = sheetNames.value.map((n) => (n === oldName ? newName : n))
    if (currentSheet.value === oldName) {
      currentSheet.value = newName
      _keepUntilSettled(newName)
    }
    return true
  }

  function duplicateSheet(srcName) {
    const copy = _freeName((n) => (n === 1 ? `${srcName} copy` : `${srcName} copy ${n}`), 1)
    run('duplicateSheet', { sheet: srcName, name: copy })
    if (srcName === currentSheet.value) _captureCurrentView()
    if (_viewBySheet[srcName]) {
      _viewBySheet[copy] = JSON.parse(JSON.stringify(_viewBySheet[srcName]))
    }
    formats?.duplicateSheet(srcName, copy)
    extras.forEach((e) => e?.duplicateSheet?.(srcName, copy))
    const at = sheetNames.value.indexOf(srcName) + 1
    sheetNames.value = [...sheetNames.value.slice(0, at), copy, ...sheetNames.value.slice(at)]
    switchSheet(copy)
    _keepUntilSettled(copy)
    return copy
  }

  function deleteSheet(name) {
    if (sheetNames.value.length <= 1 || !sheetNames.value.includes(name)) return false
    const wasCurrent = currentSheet.value === name
    run('deleteSheet', { sheet: name })
    delete _viewBySheet[name]
    formats?.deleteSheet(name)
    extras.forEach((e) => e?.deleteSheet?.(name))
    sheetNames.value = sheetNames.value.filter((n) => n !== name)
    if (wasCurrent) switchSheet(sheetNames.value[0])
    return true
  }

  function clearLooks(name) {
    delete _viewBySheet[name]
    formats?.clearSheet(name)
    extras.forEach((e) => e?.deleteSheet?.(name))
    if (name === currentSheet.value) _applyViewFor(name, { sameSheet: true })
  }

  function reorderSheets(orderedNames) {
    const order = [...sheetNames.value]
    orderedNames.forEach((name, i) => {
      const from = order.indexOf(name)
      if (from < 0 || from === i) return
      run('moveSheet', { sheet: name, index: i })
      order.splice(from, 1)
      order.splice(i, 0, name)
    })
    formats?.reorderSheets(orderedNames)
    extras.forEach((e) => e?.reorderSheets?.(orderedNames))
    sheetNames.value = order
  }

  function syncNames() {
    const next = names()
    if (_added.has(currentSheet.value) && !next.includes(currentSheet.value)) return
    sheetNames.value = next
    if (!sheetNames.value.includes(currentSheet.value)) {
      const back = returnTo?.(currentSheet.value)
      switchSheet(back && sheetNames.value.includes(back) ? back : sheetNames.value[0])
    } else if (isLoading?.() && _isMoved()) shareCursor?.()
  }

  function viewSnapshot() {
    _captureCurrentView()
    return JSON.parse(JSON.stringify(_viewBySheet))
  }

  function viewRestore(snap) {
    for (const k of Object.keys(_viewBySheet)) delete _viewBySheet[k]
    const active = currentSheet.value
    if (!snap) {
      _applyViewFor(active, { sameSheet: true, keepFits: true, keepFilter: true })
      return
    }
    const isLegacy = 'colW' in snap || 'rowH' in snap || 'freezeRows' in snap
    if (isLegacy) {
      _viewBySheet[active] = snap
    } else {
      Object.assign(_viewBySheet, JSON.parse(JSON.stringify(snap)))
    }
    _applyViewFor(active, { sameSheet: true, keepFits: true, keepFilter: true })
  }

  return {
    sheetNames,
    currentSheet,
    switchSheet,
    addSheet,
    renameSheet,
    duplicateSheet,
    deleteSheet,
    clearLooks,
    reorderSheets,
    syncNames,
    viewSnapshot,
    viewRestore,
  }
}
