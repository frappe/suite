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
  | 'steps'
  | 'step'
  | 'last_sheet'
  | 'last_line'
  | 'sort_merged'
  | 'sort_too_large'
  | 'undo_changed'
  | 'undo_looks'
  | 'undo_size'
  | 'undo_gone'
  | 'undo_nothing'
  | 'cant_undo'

interface Refused {
  reason: Reason
  sheet?: string
  cell?: string
  step?: number
  field?: string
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

export function refuseField(field: string): never {
  throw new Refusal({ reason: 'step', field })
}

export function inStep<Answer>(at: number, work: () => Answer): Answer {
  try {
    return work()
  } catch (error) {
    if (error instanceof Refusal && error.refused.step === undefined) error.refused.step = at + 1
    throw error
  }
}
