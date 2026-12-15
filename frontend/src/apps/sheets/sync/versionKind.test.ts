import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'

import { set, TestWorkbook } from './test-workbook'
import { isSavedCopy } from './versionKind'

describe('isSavedCopy', () => {
  it('knows a saved copy by its first bytes', () => {
    const live = new TestWorkbook().do(set({ A1: 'kept' }))
    expect(isSavedCopy(new TextEncoder().encode(JSON.stringify(live.save(0))))).toBe(true)
  })

  it('does not take a Yjs state or other JSON for one', () => {
    const doc = new Y.Doc()
    doc.getMap('m').set('a', 1)
    expect(isSavedCopy(Y.encodeStateAsUpdate(doc))).toBe(false)
    expect(isSavedCopy(new TextEncoder().encode('{"schema":"sheet/1"}'))).toBe(false)
    expect(isSavedCopy(new Uint8Array())).toBe(false)
  })
})
