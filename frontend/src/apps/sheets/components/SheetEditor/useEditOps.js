export function useEditOps({ currentSheet, history, syncFlags, isDirty, refitRowsFor }) {
  function pushEditOp(sheetName, beforeMap, afterMap, summary = '', extra = {}) {
    if (!beforeMap || !afterMap) return null
    const sn = sheetName || currentSheet.value
    const refs = []
    const before = {},
      after = {}
    for (const [id, a] of Object.entries(afterMap)) {
      const b = beforeMap[id] ?? ''
      if (a !== b) {
        before[id] = b
        after[id] = a
        refs.push(id)
      }
    }
    if (!refs.length) return null
    const op = { opType: 'edit', subSheet: sn, cellRefs: refs, before, after, summary, ...extra }
    const rowH = refitRowsFor?.(sn, after)
    if (rowH) {
      op.beforeRowH = rowH.before
      op.afterRowH = rowH.after
    }
    history?.pushOp?.(op)
    syncFlags?.()
    if (isDirty) isDirty.value = true
    return op
  }
  return { pushEditOp }
}
