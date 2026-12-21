import type { Component, InjectionKey } from 'vue'
import type { RouteLocationRaw, RouteRecordRaw } from 'vue-router'

import type { AppIconName } from '@/platform/app-icons'

export type PlatformCapability = 'jmap' | 'systemManager' | 'suiteAdmin' | 'member'

export type ShellFrame = 'shell' | 'none'
export type ScrollOwner = 'shell' | 'content'
export type PhoneChromeOwner = 'shell' | 'page'

declare module 'vue-router' {
  interface RouteMeta {
    area?: string
    frame?: ShellFrame
    scroll?: ScrollOwner
    phoneChrome?: PhoneChromeOwner
    scrollsUnderPhoneBar?: boolean
    allowGuest?: boolean
    title?: string
    onboarding?: boolean
  }
}

export interface AreaBadge {
  count: number
  quiet: boolean
  parts?: readonly { label: string; count: number }[]
}

export type AreaPane = 'list' | 'calendar' | 'page'

export interface AreaSkeleton {
  sidebarTitle?: () => string
  pane: AreaPane
  phoneHeader?: boolean
  shellPhoneChrome?: (path: string) => boolean
}

interface AreaBase {
  id: string
  label: () => string
  icon: Component
  to: string
  loadRoutes: () => Promise<{ routes: RouteRecordRaw[] }>
  requires?: PlatformCapability[]
  badgeNoun?: () => string
  installable?: boolean
  phoneNav?: Component
  skeleton: AreaSkeleton
  paletteSearch?: PaletteSearchSource
}

export type AreaDefinition = AreaBase &
  (
    | { placement?: 'rail'; phonePlacement?: never; menuIcon?: never }
    | {
        placement?: 'rail'
        phonePlacement: 'account'
        menuIcon: string
      }
    | { placement: 'workspace'; phonePlacement?: never; menuIcon?: never }
    | { placement: 'nested'; parent: string; phonePlacement?: never; menuIcon?: never }
  )

export type AccountSheetArea = Extract<AreaDefinition, { menuIcon: string }>

export function owningAreaId(
  areas: readonly AreaDefinition[],
  areaId: string | undefined,
): string | undefined {
  const active = areas.find((area) => area.id === areaId)
  return active?.placement === 'nested' ? active.parent : areaId
}

export interface DocumentTypeDefinition {
  key: string
  contentDoctype: string
  newLabel: () => string
  icon: AppIconName
  hasTemplates?: boolean
  loadSurface: () => Promise<Component>
  focusable?: true
  loadOpeningEditor?: () => Promise<Component>
  loadUnsavedWork?: () => Promise<Component>
  listUnsavedCopies?: () => Promise<UnsavedCopy[]>
  forgetNode?: (nodeId: string) => void
}

export interface UnsavedCopy {
  document: string
}

export const DOCUMENT_TYPES_KEY: InjectionKey<readonly DocumentTypeDefinition[]> =
  Symbol('suite:document-types')

export interface GuestFrame {
  requireSignIn(): void
  reportUnavailableLink(): void
}

export const GUEST_FRAME_KEY: InjectionKey<GuestFrame> = Symbol('suite:guest-frame')

export interface PaletteSearchResult {
  id: string
  title: string
  icon: string
  location?: string
  to: RouteLocationRaw
}

export interface PaletteSearch {
  readonly results: readonly PaletteSearchResult[]
  readonly isFetching: boolean
  cancel(): void
}

export interface PaletteSearchSource {
  label: () => string
  use(term: () => string | false): PaletteSearch
}

export interface RegisteredPaletteSearch {
  area: string
  source: PaletteSearchSource
}

export const PALETTE_SEARCH_KEY: InjectionKey<readonly RegisteredPaletteSearch[]> =
  Symbol('suite:palette-search')
