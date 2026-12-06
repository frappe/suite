export { default as SearchResultsState } from './SearchResultsState.vue'

/** A change to a search that found nothing, offered as a button. */
export interface SearchWayOut {
  label: string
  icon?: string
  onClick: () => void
}
