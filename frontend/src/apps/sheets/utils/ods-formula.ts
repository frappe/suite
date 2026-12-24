const PART = /^\$?('(?:[^']|'')+'|[^.'[\]:]*)\.(\$?[A-Za-z]{0,3}\$?\d{0,7}|#REF!)$/
const BRACKETED = /\[([^[\]]*)\]/g
const PLAIN_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/
const CELL_LIKE = /^[A-Za-z]{1,3}\d+$/

interface Part {
  sheet: string
  at: string
}

function partOf(text: string): Part | null {
  const found = PART.exec(text)
  if (!found || !found[2]) return null
  const quoted = found[1]!
  const sheet = quoted.startsWith("'") ? quoted.slice(1, -1).replace(/''/g, "'") : quoted
  return { sheet, at: found[2] }
}

export function sheetRef(name: string): string {
  return PLAIN_NAME.test(name) && !CELL_LIKE.test(name) ? name : `'${name.replace(/'/g, "''")}'`
}

function excelRef(inner: string): string | null {
  const [first, second, ...rest] = inner.split(':')
  if (rest.length || first === undefined) return null
  const from = partOf(first)
  if (!from) return null
  const to = second === undefined ? null : partOf(second)
  if (second !== undefined && !to) return null
  const sheets = to?.sheet && to.sheet !== from.sheet ? `${from.sheet}:${to.sheet}` : from.sheet
  const prefix = sheets ? `${sheetRef(sheets)}!` : ''
  return `${prefix}${from.at}${to && to.at !== from.at ? `:${to.at}` : ''}`
}

export function excelFormula(formula: string): string {
  if (!formula.includes('[')) return formula
  return formula
    .split(/("(?:[^"]|"")*")/)
    .map((piece, i) =>
      i % 2 ? piece : piece.replace(BRACKETED, (whole, inner: string) => excelRef(inner) ?? whole),
    )
    .join('')
}

const NAMED = { apos: "'", quot: '"', lt: '<', gt: '>', amp: '&' } as const
const ENTITY = /&(?:#x([\da-fA-F]{1,6})|#(\d{1,7})|(apos|quot|lt|gt|amp));/g

export function odsSheetName(name: string): string {
  return name.replace(ENTITY, (whole, hex?: string, dec?: string, named?: keyof typeof NAMED) => {
    if (named) return NAMED[named]
    const code = hex ? parseInt(hex, 16) : Number(dec)
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole
  })
}
