import type { HistoryState } from 'vue-router'

const OPENING_LOCATION = 'driveLocation'

export function openingLocationState(label: string | null | undefined): HistoryState {
  return label ? { [OPENING_LOCATION]: label } : {}
}

export function openingLocation(state: HistoryState): string | null {
  const label = state[OPENING_LOCATION]
  return typeof label === 'string' && label ? label : null
}

const OPENING_FILE = 'driveFile'

export function openingFileState(): HistoryState {
  return { [OPENING_FILE]: true }
}

export function opensFile(state: HistoryState): boolean {
  return state[OPENING_FILE] === true
}
