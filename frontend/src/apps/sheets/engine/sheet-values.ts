export type SheetValues<T> = Record<string, T>

export function createSheetValues<T>(store: SheetValues<T> = {}) {
  function set(sheet: string, value: T | null) {
    if (value === null) delete store[sheet]
    else store[sheet] = value
  }

  return {
    get: (sheet: string): T | undefined => store[sheet],
    set,
    renameSheet(from: string, to: string) {
      if (from === to || store[from] === undefined) return
      store[to] = store[from]
      delete store[from]
    },
    duplicateSheet(from: string, copy: string) {
      if (store[from] !== undefined) store[copy] = store[from]
    },
    deleteSheet: (sheet: string) => set(sheet, null),
    snapshot: () => ({ ...store }),
    restore(snap: SheetValues<T>) {
      for (const sheet of Object.keys(store)) delete store[sheet]
      Object.assign(store, snap)
    },
  }
}
