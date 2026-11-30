const AMOUNT = /^([-+]?)\s*([₹£])\s*(\d[\d,]*(?:\.\d+)?)$/

export interface TypedCurrency {
  input: string
  symbol: string
}

export function typedCurrency(input: string): TypedCurrency | null {
  const m = AMOUNT.exec(input.trim())
  if (!m) return null
  const [, sign = '', symbol = '', digits = ''] = m
  return { input: `${sign}$${digits.replace(/,/g, '')}`, symbol }
}

export function withSymbol(numFmt: string, symbol: string): string {
  return numFmt.replace(/\$/g, `"${symbol}"`)
}
