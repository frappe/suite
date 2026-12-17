type Reason =
  | 'no_sheets'
  | 'too_many_sheets'
  | 'name'
  | 'taken'
  | 'no_sheet'
  | 'start'
  | 'rows'
  | 'value'
  | 'too_long'
  | 'too_many_cells'
  | 'past_grid'
  | 'merged'
  | 'protected'
  | 'too_large'
  | 'too_many_values'
  | 'row'
  | 'heights'
  | 'height'
  | 'gone'
  | 'gone_sheet'
  | 'changed'
  | 'old'
  | 'range'
  | 'include'
  | 'too_large_range'

interface Refused {
  reason: Reason
  sheet?: string
  cell?: string
}

export class Refusal extends Error {
  constructor(readonly refused: Refused) {
    super(refused.reason)
  }
}

export function refuse(reason: Reason, sheet?: string, cell?: string): never {
  const refused: Refused = { reason }
  if (sheet !== undefined) refused.sheet = sheet
  if (cell) refused.cell = cell
  throw new Refusal(refused)
}
