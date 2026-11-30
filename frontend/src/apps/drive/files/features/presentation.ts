import type { LocationQuery, Router } from 'vue-router'

export type FilesViewMode = 'list' | 'grid'
export type FilesSort = 'title' | 'owner' | 'modified' | 'kind' | 'size'
export type FilesDirection = 'asc' | 'desc'
export const FILES_COLUMNS = ['access', 'owner', 'modified', 'kind', 'size'] as const
export type FilesColumn = (typeof FILES_COLUMNS)[number]
export type FilesDateColumn = 'modified' | 'opened' | 'trashed'

export interface PresentationState {
  view: FilesViewMode
  sort: FilesSort
  dir: FilesDirection
  columns: FilesColumn[]
}

export interface PresentationPreference extends PresentationState {
  toggled: string[]
}

export type PresentationChange = Partial<Pick<PresentationState, 'view' | 'sort' | 'dir'>>

export const DEFAULT_PRESENTATION: PresentationState = {
  view: 'list',
  sort: 'title',
  dir: 'asc',
  columns: [...FILES_COLUMNS],
}

const LEGACY_DEFAULT_COLUMNS: readonly FilesColumn[] = ['owner', 'modified']

const DEFAULT_DIRECTION: Record<FilesSort, FilesDirection> = {
  title: 'asc',
  kind: 'asc',
  owner: 'asc',
  modified: 'desc',
  size: 'desc',
}

export function nextSort(
  current: Pick<PresentationState, 'sort' | 'dir'>,
  column: FilesSort,
): Pick<PresentationState, 'sort' | 'dir'> {
  if (current.sort !== column) return { sort: column, dir: DEFAULT_DIRECTION[column] }
  return { sort: column, dir: current.dir === 'asc' ? 'desc' : 'asc' }
}

const KEY = 'suite-drive-files-presentation-v1'

export function resolvePresentation(
  query: LocationQuery,
  preference: Partial<PresentationPreference> | null = readPresentationPreference(),
  viewOverride: FilesViewMode | null = null,
): PresentationState {
  const saved = { ...DEFAULT_PRESENTATION, ...(preference ?? {}) }
  return {
    view: oneOf(query.view, ['list', 'grid']) ?? viewOverride ?? saved.view,
    sort: oneOf(query.sort, ['title', 'owner', 'modified', 'kind', 'size']) ?? saved.sort,
    dir: oneOf(query.dir, ['asc', 'desc']) ?? saved.dir,
    columns: resolveColumns(saved),
  }
}

function resolveColumns(saved: Partial<PresentationPreference>): FilesColumn[] {
  const chosen = normalizeColumns(saved.columns)
  const toggled = toggledColumns(saved)
  return FILES_COLUMNS.filter((column) => !toggled.includes(column) || chosen.includes(column))
}

function toggledColumns(saved: Partial<PresentationPreference>): string[] {
  if (Array.isArray(saved.toggled)) return saved.toggled
  const listed = normalizeColumns(saved.columns)
  const isOldDefault =
    listed.length === LEGACY_DEFAULT_COLUMNS.length &&
    LEGACY_DEFAULT_COLUMNS.every((column) => listed.includes(column))
  return isOldDefault ? [] : ['owner', 'modified', 'kind', 'size']
}

export function writeColumnChoice(
  shown: readonly FilesColumn[],
  column: FilesColumn,
  visible: boolean,
): void {
  const toggled = toggledColumns(readPresentationPreference() ?? {})
  writePresentationPreference({
    columns: visible ? [...new Set([...shown, column])] : shown.filter((item) => item !== column),
    toggled: [...new Set([...toggled, column])],
  })
}

export async function replacePresentation(
  router: Router,
  state: PresentationState,
  change: PresentationChange,
): Promise<void> {
  const next = { ...state, ...change }
  writePresentationPreference({ view: next.view, sort: next.sort, dir: next.dir })
  await router.replace({
    query: {
      ...router.currentRoute.value.query,
      view: next.view,
      sort: next.sort,
      dir: next.dir,
    },
  })
}

export function writePresentationPreference(change: Partial<PresentationPreference>): void {
  if (typeof localStorage === 'undefined') return
  try {
    const { view, sort, dir, columns, toggled } = { ...readPresentationPreference(), ...change }
    localStorage.setItem(KEY, JSON.stringify({ view, sort, dir, columns, toggled }))
  } catch {}
}

export function readPresentationPreference(): Partial<PresentationPreference> | null {
  if (typeof localStorage === 'undefined') return null
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | null {
  const item = Array.isArray(value) ? value[0] : value
  return allowed.find((candidate) => candidate === item) ?? null
}

function normalizeColumns(value: unknown): FilesColumn[] {
  if (!Array.isArray(value)) return [...LEGACY_DEFAULT_COLUMNS]
  return value.filter((column): column is FilesColumn =>
    FILES_COLUMNS.some((candidate) => candidate === column),
  )
}
