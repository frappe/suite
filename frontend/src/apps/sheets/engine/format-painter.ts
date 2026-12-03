import type { Format, FormatsEngine } from './formats.js'

export function formatPainterOps(formats: FormatsEngine, source: Format) {
  const { hyperlink: _link, ...look } = source
  const replace = (shown: Format, below: readonly string[] = []): Format => {
    const out: Format = {}
    for (const key of [...Object.keys(shown), ...below]) if (key !== 'hyperlink') out[key] = null
    return { ...out, ...look }
  }
  const setCells = (ids: readonly string[], sn: string) => {
    for (const id of ids) formats.set(id, replace(formats.get(id, sn)), sn)
  }
  return {
    cols: (cols: readonly number[], sn: string) => {
      setCells(formats.overridesInCols(cols, null, sn), sn)
      for (const c of cols) formats.setCol(c, replace(formats.getCol(c, sn)), sn)
    },
    rows: (rows: readonly number[], sn: string) => {
      setCells(formats.overridesInRows(rows, null, sn), sn)
      const below = formats.colKeys(sn)
      for (const r of rows) formats.setRow(r, replace(formats.getRow(r, sn), below), sn)
    },
    cells: setCells,
  }
}
