export { default as SearchResultsState } from './SearchResultsState.vue'

/** A change to a search that found nothing, offered as a button or, after the first, a link. */
export interface SearchWayOut {
  label: string
  onClick: () => void
}
