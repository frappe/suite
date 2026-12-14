import { computed, type Ref } from 'vue'
import { useRoute } from 'vue-router'

import { calendarArea, useUpcomingSummary } from '@/apps/calendar'
import { driveUploadProgress, filesArea } from '@/apps/drive'
import { mailArea, useInboxSummary, type InboxSummary } from '@/apps/mail'
import { meetArea } from '@/apps/meet'
import { peopleArea } from '@/apps/people'
import { adminArea } from '@/composition/admin'
import { homeArea } from '@/composition/home'
import type { FaviconInk } from '@/platform/app-icons'
import type { AreaBadge, AreaDefinition, RegisteredPaletteSearch } from '@/platform/contracts'
import type { TabIcon } from '@/platform/page-meta'
import { hasCapabilities, useSession, type Session } from '@/platform/session'
import type { AreaProgressSource } from '@/shell/areaProgress'

export const areaDefinitions: readonly AreaDefinition[] = [
  homeArea,
  filesArea,
  mailArea,
  calendarArea,
  meetArea,
  peopleArea,
  adminArea,
]

export const paletteSearchSources: readonly RegisteredPaletteSearch[] = areaDefinitions.flatMap(
  (area) => (area.paletteSearch ? [{ area: area.id, source: area.paletteSearch }] : []),
)

export function findArea(id: string): AreaDefinition | undefined {
  return areaDefinitions.find((area) => area.id === id)
}

// Only the tab gets these colours; the rail keeps its gray icons.
const TAB_INK = new Map<string, FaviconInk>([
  [mailArea.id, 'blue'],
  [calendarArea.id, 'blue'],
  [meetArea.id, 'red'],
])

/**
 * The icon for a browser tab on an area's pages, so open tabs tell sub-apps apart.
 * Home and workspace pages such as Admin are Suite itself and keep the Suite logo.
 */
export function areaTabIcon(id: string | undefined): TabIcon | undefined {
  const area = id ? findArea(id) : undefined
  if (!area || area.id === homeArea.id || area.placement === 'workspace') return undefined
  return { icon: area.icon, ink: TAB_INK.get(area.id) }
}

export interface AppRegistry {
  areas: readonly AreaDefinition[]
  badges: Readonly<Ref<AreaBadges>>
}

export function useAppRegistry(session: Session = useSession()): AppRegistry {
  const inbox = useInboxSummary(() => session.capabilities.value.jmap)
  const upcoming = useUpcomingSummary(() => session.capabilities.value.jmap)

  return {
    get areas() {
      return areaDefinitions.filter((area) => areaIsAvailable(area, session))
    },
    badges: computed(() => deriveAreaBadges(inbox.data, upcoming.data)),
  }
}

export interface AreaWork {
  progress: AreaProgressSource
  showUploadTracker: Readonly<Ref<boolean>>
}

export function useAreaWork(): AreaWork {
  const drive = driveUploadProgress()
  const route = useRoute()
  return {
    progress: {
      progress: (area) => (area === filesArea.id ? drive.current : null),
      open: (area) => {
        if (area === filesArea.id) drive.open()
      },
    },
    showUploadTracker: computed(() => drive.busy && route.meta.area === filesArea.id),
  }
}

interface AreaBadges {
  readonly mail: AreaBadge
  readonly calendar: AreaBadge
  readonly [area: string]: AreaBadge | undefined
}

export function deriveAreaBadges(
  inbox: InboxSummary | undefined,
  upcoming?: UpcomingSummary,
): AreaBadges {
  const unread = Math.max(0, inbox?.unread ?? 0)
  const accounts = inbox?.accounts ?? []
  const waiting = accounts.filter((account) => account.unread > 0)
  return {
    mail: {
      count: unread,
      quiet: unread > 0 && !waiting.some((account) => account.personal),
      parts:
        accounts.length > 1
          ? waiting.map((account) => ({ label: account.name, count: account.unread }))
          : undefined,
    },
    calendar: {
      count: Math.max(0, upcoming?.upcoming ?? 0),
      quiet: false,
      parts: upcomingParts(upcoming?.accounts ?? []),
    },
  }
}

interface UpcomingSummary {
  upcoming: number
  accounts?: readonly { name: string; upcoming: number; personal: boolean }[]
}

function upcomingParts(accounts: NonNullable<UpcomingSummary['accounts']>) {
  const busy = accounts.filter((account) => account.upcoming > 0)
  if (busy.length === 0 || (busy.length === 1 && busy[0].personal)) return undefined
  return busy.map((account) => ({ label: account.name, count: account.upcoming }))
}

export function areaIsAvailable(area: AreaDefinition, session: Session = useSession()): boolean {
  return hasCapabilities(area.requires, session)
}
