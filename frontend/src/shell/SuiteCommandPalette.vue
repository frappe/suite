<template>
  <CommandPalette
    v-model:open="root.paletteOpen"
    v-model:query="query"
    :class="{ 'mail-mobile-search-page': mailSearchOnly }"
    :filterable="false"
    :title="__('Search Suite')"
    @keydown.capture="handlePaletteEnter"
    @select="selectItem"
  >
    <DialogDescription class="sr-only">
      {{ __('Search across Suite apps, commands, and content.') }}
    </DialogDescription>
    <CommandPaletteInput
      ref="paletteInput"
      :placeholder="
        mailAppliedFilters.length && !mailSearchOnly
          ? __('Search · {0} removes last filter', [String(removeMailFilterShortcut)])
          : hasFilterPanel
            ? __('Search')
            : palettePlaceholder
      "
      @mousedown="showFilters = false"
      @input="showFilters = false"
      @keydown.backspace="handleMailFilterBackspace"
    >
      <template #prefix>
        <button
          v-if="mailSearchOnly"
          type="button"
          class="flex shrink-0"
          :aria-label="__('Back')"
          @click="leaveMobileSearch"
        >
          <span class="lucide-arrow-left size-4 text-ink-gray-5" />
        </button>
        <span v-else class="lucide-search size-4 shrink-0 text-ink-gray-6" />
      </template>
      <template v-if="hasFilterPanel" #suffix>
        <Button
          :variant="showFilters ? 'subtle' : 'ghost'"
          icon="lucide-sliders-horizontal"
          size="sm"
          :aria-label="__('Filters')"
          :aria-expanded="showFilters"
          @mousedown.prevent
          @click="toggleFilters"
        />
      </template>
    </CommandPaletteInput>

    <div
      v-if="mailSearchActive && !showFilters"
      class="mail-search-filters relative flex shrink-0 flex-wrap items-center gap-1.5 px-4 py-2"
      :class="{ 'pr-12': mailAppliedFilters.length && !mailSearchOnly }"
    >
      <span
        v-for="filter in mailAppliedFilters"
        :key="filter.key"
        class="inline-flex h-7 shrink-0 items-center gap-1 rounded-4 bg-surface-gray-2 pl-2 pr-1 text-xs"
      >
        <Tooltip :text="`Click to ${mailFilterVerb(filter.key).toLowerCase()}`">
          <span
            class="max-w-40 cursor-pointer truncate hover:text-ink-gray-8"
            role="button"
            tabindex="0"
            :aria-label="`${mailFilterVerb(filter.key)} ${getMailFilterLabel(filter)}`"
            @mousedown.prevent
            @click.stop="activateMailFilter(filter.key)"
            @keydown.enter.space.prevent="activateMailFilter(filter.key)"
            >{{ getMailFilterLabel(filter) }}</span
          >
        </Tooltip>
        <button
          class="rounded-4 p-1 text-ink-gray-5 hover:text-ink-gray-8"
          :aria-label="__('Remove filter')"
          @mousedown.prevent
          @click.stop="removeMailFilter(filter.key)"
        >
          <span class="lucide-x size-3" aria-hidden="true" />
        </button>
      </span>
      <Button
        v-for="option in availableMailFilterOptions"
        :key="option.key"
        variant="outline"
        size="sm"
        class="!h-7 text-xs"
        @mousedown.prevent
        @click="applyMailQuickFilter(option)"
      >
        <span class="flex items-center gap-1">
          <span class="lucide-plus size-3" aria-hidden="true" />
          {{ option.label }}
        </span>
      </Button>
      <Button
        v-if="mailAppliedFilters.length"
        variant="ghost"
        :icon="mailSearchOnly ? undefined : 'lucide-x'"
        :label="mailSearchOnly ? __('Clear') : undefined"
        size="sm"
        class="mail-search-clear"
        :class="mailSearchOnly ? '-ml-0.5' : 'absolute right-4 top-2 !size-7 !p-0'"
        :aria-label="__('Clear all filters')"
        :tooltip="mailSearchOnly ? undefined : __('Clear filters')"
        @mousedown.prevent
        @click="mailAppliedFilters = []"
      />
    </div>

    <CalendarFilterBadges
      v-if="calendarSearchActive && !showFilters"
      :badges="calendarBadges"
      @edit="editCalendarFilter"
      @remove="removeCalendarFilter"
      @clear="resetCalendarFilters"
    />

    <CalendarFilterPanel
      v-if="calendarSearchActive && showFilters"
      :filter="calendarFilter"
      :focus-field="calendarFilterToEdit"
      :account="String(route.params.accountId || '')"
      :calendar-options="calendarFilterOptions"
    />

    <MailFilterPanel
      v-else-if="mailSearchActive && showFilters"
      v-model:filters="mailPanelFilters"
      v-model:all-accounts="mailAllAccounts"
      :has-multiple-accounts="hasMultipleMailAccounts"
    />

    <CommandPaletteList v-else>
      <template
        v-if="
          mailSearchOnly &&
          !normalizedQuery &&
          !mailAppliedFilters.length &&
          recentMailSearches.length
        "
      >
        <div class="mb-2.5 mt-3 flex items-center justify-between px-5 text-base text-ink-gray-5">
          <span>{{ __('Recent') }}</span>
          <button
            type="button"
            class="text-sm text-ink-gray-5 hover:text-ink-gray-8"
            @mousedown.prevent
            @click="clearRecentMailSearches"
          >
            {{ __('Clear') }}
          </button>
        </div>
        <CommandPaletteGroup class="!mt-0">
          <CommandPaletteItem
            v-for="recent in recentMailSearches"
            :key="mailSearchKey(recent)"
            :value="recent"
          >
            <template #prefix>
              <span class="mr-3 flex size-5 shrink-0 items-center justify-center text-ink-gray-7">
                <span class="lucide-history size-5" aria-hidden="true" />
              </span>
            </template>
            <span class="truncate">{{ recent.label }}</span>
            <template #suffix>
              <button
                class="rounded-4 p-1 text-ink-gray-5 hover:text-ink-gray-8"
                :aria-label="__('Remove from recent searches')"
                @mousedown.prevent
                @click.stop="forgetMailSearch(recent)"
              >
                <span class="lucide-x size-3.5" aria-hidden="true" />
              </button>
            </template>
          </CommandPaletteItem>
        </CommandPaletteGroup>
      </template>
      <CommandPaletteGroup v-if="navigationMode && exactApps.length" :label="__('Navigate')">
        <CommandPaletteItem v-for="item in exactApps" :key="item.area.id" :value="item">
          <template #prefix>
            <component :is="item.area.icon" class="mr-3 size-[18px] shrink-0" aria-hidden="true" />
          </template>
          {{ item.label }}
        </CommandPaletteItem>
      </CommandPaletteGroup>

      <CommandPaletteGroup v-if="filteredCommands.length" :label="__('Suggested')">
        <CommandPaletteItem
          v-for="command in filteredCommands"
          :key="command.id"
          :value="command"
          :disabled="command.disabled"
        >
          <template #prefix>
            <span class="mr-3 flex size-4 shrink-0 items-center justify-center text-ink-gray-7">
              <span :class="command.icon || 'lucide-command'" class="size-4" aria-hidden="true" />
            </span>
          </template>
          {{ command.label }}
          <template v-if="command.shortcut" #suffix>
            <KeyboardShortcut class="palette-command-shortcut" :combo="command.shortcut" bg />
          </template>
          <template v-else-if="command.description" #suffix>
            <span class="text-p-xs text-ink-gray-5">{{ command.description }}</span>
          </template>
        </CommandPaletteItem>
      </CommandPaletteGroup>

      <CommandPaletteGroup v-if="meetResults.length" :label="__('Meet')">
        <CommandPaletteItem v-for="meeting in meetResults" :key="meeting.name" :value="meeting">
          <template #prefix>
            <span class="mr-3 flex size-4 shrink-0 items-center justify-center text-ink-gray-7">
              <span class="lucide-video size-4" aria-hidden="true" />
            </span>
          </template>
          <HighlightedText :text="meeting.title || meeting.name" :term="searchWords" />
          <template v-if="meeting.modified" #suffix>
            <span class="text-p-xs text-ink-gray-5">{{ formatModified(meeting.modified) }}</span>
          </template>
        </CommandPaletteItem>
      </CommandPaletteGroup>

      <CommandPaletteGroup v-if="contentResults.length" :label="resultsLabel(contentLabel)">
        <CommandPaletteItem v-for="result in contentResults" :key="result.id" :value="result">
          <template #prefix>
            <span class="mr-3 size-4 shrink-0" :class="result.icon" aria-hidden="true" />
          </template>
          <HighlightedText :text="result.title" :term="searchWords" />
          <template v-if="result.location" #suffix>
            <span class="truncate text-p-xs text-ink-gray-5">{{ result.location }}</span>
          </template>
        </CommandPaletteItem>
      </CommandPaletteGroup>

      <CommandPaletteGroup v-if="calendarResults.length" :label="resultsLabel('Events')">
        <CommandPaletteItem
          v-for="event in calendarResults"
          :key="event.name"
          :value="event"
          class="[&_[data-slot=command-palette-item-label]]:flex-1"
        >
          <CalendarSearchResult
            :result="event"
            :calendar-options="calendarFilterOptions"
            :term="searchWords"
          />
        </CommandPaletteItem>
      </CommandPaletteGroup>

      <MailSearchSuggestions :suggestions="mailSuggestions" :roomy="mailSearchOnly" />

      <CommandPaletteGroup v-if="mailResults.length" :label="resultsLabel('Messages')">
        <CommandPaletteItem
          v-for="mail in mailResults"
          :key="`${mail.account}-${mail.thread_id}`"
          :value="mail"
          class="group [&_[data-slot=command-palette-item-label]]:flex-1"
        >
          <MailSearchResult :result="mail" :term="mailSearchWords" />
        </CommandPaletteItem>
        <CommandPaletteItem v-if="mailTotal > mailResults.length" :value="mailSearchPageItem">
          <template #prefix>
            <span class="mr-3 flex size-4 shrink-0 items-center justify-center text-ink-gray-7">
              <span class="lucide-arrow-right size-4" aria-hidden="true" />
            </span>
          </template>
          {{ mailSearchPageLabel }}
        </CommandPaletteItem>
      </CommandPaletteGroup>

      <CommandPaletteGroup v-if="navigationMode && remainingApps.length" :label="__('Navigate')">
        <CommandPaletteItem v-for="item in remainingApps" :key="item.area.id" :value="item">
          <template #prefix>
            <component :is="item.area.icon" class="mr-3 size-[18px] shrink-0" aria-hidden="true" />
          </template>
          {{ item.label }}
        </CommandPaletteItem>
      </CommandPaletteGroup>
    </CommandPaletteList>

    <CommandPaletteEmpty
      v-if="!showFilters && (normalizedQuery || mailAppliedFilters.length || calendarFilterAsked)"
      :class="{ '!py-0': mailSearchSettled }"
    >
      <SearchResultsState
        v-if="mailSearchSettled"
        v-bind="mailSearchEmpty"
        :failed="mailSearchFailed"
        :retry="retryMailSearch"
      />
      <template v-else>{{ emptyMessage }}</template>
    </CommandPaletteEmpty>

    <CommandPaletteFooter v-slot="{ active }" class="!justify-between !px-2.5 !text-xs">
      <span class="hidden items-center gap-4 sm:flex">
        <span class="flex items-center gap-1">
          <span class="inline-flex items-center rounded-1 bg-surface-gray-2 p-0.5 text-ink-gray-5">
            <span class="lucide-arrow-down size-4" />
          </span>
          <span class="inline-flex items-center rounded-1 bg-surface-gray-2 p-0.5 text-ink-gray-5">
            <span class="lucide-arrow-up size-4" />
          </span>
          <span>{{ __('to navigate') }}</span>
        </span>
        <span class="flex items-center gap-1">
          <span
            class="inline-flex items-center rounded-1 bg-surface-gray-2 px-1 py-0.5 text-[11px] text-ink-gray-5"
            >{{ __('esc') }}</span
          >
          <span>{{ __('to close') }}</span>
        </span>
        <span v-if="!navigationMode && !mailSearchOnly" class="flex items-center gap-1">
          <span
            class="inline-flex items-center rounded-1 bg-surface-gray-2 px-1 py-0.5 text-[11px] text-ink-gray-5"
            >&gt;</span
          >
          <span>{{ __('to switch apps') }}</span>
        </span>
      </span>
      <span class="ml-auto flex min-w-40 items-center justify-end gap-1">
        <span class="inline-flex items-center rounded-1 bg-surface-gray-2 p-0.5 text-ink-gray-5">
          <span class="lucide-corner-down-left size-4" />
        </span>
        <span>{{ enterHint(active) }}</span>
      </span>
    </CommandPaletteFooter>
  </CommandPalette>
</template>

<script setup lang="ts">
import { refDebounced } from '@vueuse/core'
import { Button, KeyboardShortcut, Tooltip, useKeyboardShortcut } from 'frappe-ui'
import {
  CommandPalette,
  CommandPaletteEmpty,
  CommandPaletteFooter,
  CommandPaletteGroup,
  CommandPaletteInput,
  CommandPaletteItem,
  CommandPaletteList,
  type CommandPaletteSelectEvent,
  type CommandPaletteValue,
} from 'frappe-ui/experimental'
import { DialogDescription } from 'reka-ui'
import { computed, inject, nextTick, onScopeDispose, ref, watch } from 'vue'
import { useRoute, useRouter, type RouteLocationRaw } from 'vue-router'

import { api, useQuery, type InputOf } from '@/api'
import CalendarFilterBadges from '@/apps/calendar/components/CommandPalette/CalendarFilterBadges.vue'
import CalendarFilterPanel from '@/apps/calendar/components/CommandPalette/CalendarFilterPanel.vue'
import CalendarSearchResult from '@/apps/calendar/components/CommandPalette/CalendarSearchResult.vue'
import type { CalendarSearchResult as CalendarSearchResultItem } from '@/apps/calendar/components/CommandPalette/types'
import { useCalendarSearchFilters } from '@/apps/calendar/composables/useCalendarSearchFilters'
import { userStore as calendarUserStore } from '@/apps/calendar/stores/user'
import { eventStartLocal } from '@/apps/calendar/utils/eventTime'
import MailFilterPanel from '@/apps/mail/components/CommandPalette/MailFilterPanel.vue'
import MailSearchResult from '@/apps/mail/components/CommandPalette/MailSearchResult.vue'
import MailSearchSuggestions from '@/apps/mail/components/CommandPalette/MailSearchSuggestions.vue'
import { parseMailSearchQuery } from '@/apps/mail/components/CommandPalette/searchQuery'
import type {
  MailContactSuggestion,
  MailFilterSuggestion,
  MailRecentSearch,
  MailSearchResult as MailResult,
} from '@/apps/mail/components/CommandPalette/types'
import {
  useMailCommandPaletteSearch,
  type MailFilterOption,
} from '@/apps/mail/composables/useMailCommandPaletteSearch'
import { userStore } from '@/apps/mail/stores/user'
import {
  hasMailSearchQuery,
  mailSearchEmptyState,
  mailSearchRoute,
  searchedOnlyAccount,
  useScreenSize,
} from '@/apps/mail/utils/composables'
import HighlightedText from '@/components/HighlightedText.vue'
import {
  PALETTE_SEARCH_KEY,
  type AreaDefinition,
  type PaletteSearchResult,
} from '@/platform/contracts'
import { SearchResultsState } from '@/platform/search-results'
import { openAreaShortcuts } from '@/platform/shortcuts'
import { cycleThemeAndAnnounce, nextThemeMode, useTheme, type ThemeMode } from '@/platform/theme'
import { userTimeZone } from '@/platform/time-zone'
import { translate as __ } from '@/platform/translation'
import { openSettings } from '@/shell/settings/useSettingsDialog'
import { useRootStore, type PaletteCommand } from '@/stores/root'

function formatModified(value: string | undefined): string {
  if (!value) return ''
  const date = new Date(value.includes('T') ? value : value.replace(' ', 'T'))
  if (Number.isNaN(date.getTime())) return value
  const now = new Date()
  const minutes = Math.floor((now.getTime() - date.getTime()) / 60_000)
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000)
  if (days === 0 && minutes >= 0) {
    if (minutes < 1) return __('Just now')
    if (minutes < 60) return __('{0} min ago', [minutes])
    return __('{0} hr ago', [Math.floor(minutes / 60)])
  }
  if (days === 1) return __('Yesterday')
  const sameYear = date.getFullYear() === now.getFullYear()
  return new Intl.DateTimeFormat(
    undefined,
    sameYear ? { month: 'short', day: 'numeric' } : { dateStyle: 'medium' },
  ).format(date)
}

interface MeetResult {
  resultType: 'meeting'
  name: string
  title?: string
  modified?: string
}

interface ContentResult extends PaletteSearchResult {
  resultType: 'content'
}

interface MailSearchPageItem {
  resultType: 'mail-search-page'
}

type PaletteItem =
  | MailSearchPageItem
  | MeetResult
  | ContentResult
  | CalendarSearchResultItem
  | MailResult
  | MailContactSuggestion
  | MailFilterSuggestion
  | MailRecentSearch
  | PaletteCommand
  | AreaSwitchItem

const themeActionLabels: Record<ThemeMode, string> = {
  light: 'Switch to light theme',
  dark: 'Switch to dark theme',
  automatic: 'Use system theme',
}
const themeIcons: Record<ThemeMode, string> = {
  light: 'lucide-sun',
  dark: 'lucide-moon',
  automatic: 'lucide-monitor',
}

type AreaSwitchItem = { area: AreaDefinition; label: string }

const props = defineProps<{
  areas: readonly AreaDefinition[]
}>()

const minimumQueryLength = 3
const calendarMinimumQueryLength = 1
const CALENDAR_RESULT_LIMIT = 10
const root = useRootStore()
const route = useRoute()
const router = useRouter()
const { isMobile } = useScreenSize()
const mailHasSearchQuery = computed(() => hasMailSearchQuery(route.query))
const removeMailFilterShortcut = /Mac|iPod|iPhone|iPad/.test(navigator.platform)
  ? '⌘⌫'
  : 'Ctrl+Backspace'
const paletteInput = ref<{ $el: HTMLElement } | null>(null)
const paletteInputEl = () => paletteInput.value?.$el.querySelector<HTMLInputElement>('input')
const query = ref('')
const mailSearchOnly = computed(() => isMobile.value && mailSearchActive.value)

const navigationMode = computed(
  () => !mailSearchOnly.value && query.value.trimStart().startsWith('>'),
)
const activeApp = computed(() => String(route.meta.area ?? ''))
const isMailSearchRoute = computed(
  () => mailSearchActive.value && route.params.mailbox === 'search',
)
const mailSearchActive = computed(() => activeApp.value === 'mail')
const {
  allAccounts: mailAllAccounts,
  appliedFilters: mailAppliedFilters,
  availableFilterOptions: availableMailFilterOptions,
  filter: mailFilter,
  filterValues: mailFilterValues,
  hasMultipleAccounts: hasMultipleMailAccounts,
  pending: mailSearchPending,
  failed: mailSearchFailed,
  retry: retryMailSearch,
  searchesAllAccounts: mailSearchesAllAccounts,
  operatorContext: mailOperatorContext,
  results: mailResults,
  suggestions: mailSuggestions,
  total: mailTotal,
  absorbQueryFilters: absorbMailQueryFilters,
  applyFilter: applyMailFilter,
  canInvert: canInvertMailFilter,
  editFilter: editMailFilterValue,
  invertFilter: invertMailFilter,
  useOperator: useMailOperator,
  removeFilter: removeMailFilter,
  setFilters: setMailFilters,
  getFilterLabel: getMailFilterLabel,
  selectContact: selectMailContact,
  selectFilterSuggestion: selectMailFilterSuggestion,
  search: searchMail,
  cancel: cancelMailSearch,
  reset: resetMailSearch,
  recentSearches: recentMailSearches,
  rememberSearch: rememberMailSearch,
  restoreSearch: restoreMailSearch,
  forgetSearch: forgetMailSearch,
  clearRecentSearches: clearRecentMailSearches,
  searchKey: mailSearchKey,
} = useMailCommandPaletteSearch(query, mailSearchActive)
const showFilters = ref(false)
const calendarSearchActive = computed(() => activeApp.value === 'calendar')
const hasFilterPanel = computed(() => mailSearchActive.value || calendarSearchActive.value)
const {
  filter: calendarFilter,
  badges: calendarFilterBadges,
  params: calendarFilterParams,
  isNarrowed: calendarIsNarrowed,
  removeFilter: removeCalendarFilter,
  reset: resetCalendarFilters,
} = useCalendarSearchFilters()
let calendarUser: ReturnType<typeof calendarUserStore> | undefined
const calendarFilterOptions = computed(() =>
  calendarSearchActive.value ? ((calendarUser ??= calendarUserStore()).calendarOptions ?? []) : [],
)
const calendarFilterToEdit = ref('')

const editCalendarFilter = (key: string) => {
  calendarFilterToEdit.value = key
  showFilters.value = true
}

watch(showFilters, (open) => {
  if (!open) calendarFilterToEdit.value = ''
})

const calendarBadges = computed(() =>
  calendarFilterBadges(
    (value) => calendarFilterOptions.value.find((o) => o.value === value)?.label || value,
  ),
)
const calendarFilterAsked = computed(() => calendarSearchActive.value && calendarIsNarrowed.value)
const mailSearchAsked = computed(
  () =>
    mailSearchActive.value &&
    !showFilters.value &&
    Boolean(normalizedQuery.value || mailAppliedFilters.value.length),
)
const mailPanelFilters = computed({
  get: () => mailFilterValues.value,
  set: (filters: Record<string, string>) => setMailFilters(filters),
})

async function selectInPaletteInput(selection: { start: number; end: number }) {
  await nextTick()
  const input = paletteInputEl()
  if (!input) return
  input.focus()
  input.setSelectionRange(selection.start, selection.end)
}

const mailFilterVerb = (key: string) => (canInvertMailFilter(key) ? 'Invert' : 'Edit')
function activateMailFilter(key: string) {
  if (canInvertMailFilter(key)) invertMailFilter(key)
  else void editMailFilter(key)
}

async function editMailFilter(key: string) {
  const selection = editMailFilterValue(key)
  if (selection) await selectInPaletteInput(selection)
}

function toggleFilters() {
  showFilters.value = !showFilters.value
  if (showFilters.value) absorbMailQueryFilters()
}

const mailSearchPageItem: MailSearchPageItem = {
  resultType: 'mail-search-page',
}
const mailSearchPageLabel = computed(() => {
  const text = query.value.trim()
  return text ? `See all results for "${text}"` : 'See all results for these filters'
})
let openSelectionInNewTab = false

useKeyboardShortcut([
  {
    combo: 'Mod+K',
    description: 'Search Suite',
    group: 'Suite',
    allowInInput: true,
    handler: () => {
      root.paletteOpen = true
    },
  },
])

const shellSettingsCommandId = 'shell-settings'
const theme = useTheme()
const canChangeTheme = computed(() => route.name !== 'meet-meeting')
const nextTheme = computed(() => {
  const mode = nextThemeMode(theme.savedMode.value)
  return { label: themeActionLabels[mode], icon: themeIcons[mode] }
})
const unregisterSuiteCommands = root.registerPaletteGroups(
  'suite',
  computed(() => [
    {
      commands: [
        ...(canChangeTheme.value
          ? [
              {
                id: 'suite-cycle-theme',
                label: nextTheme.value.label,
                shortcut: 'Mod+Shift+K',
                enterHint: nextTheme.value.label.toLowerCase(),
                icon: nextTheme.value.icon,
                keywords: ['appearance', 'color scheme', 'theme'],
                keepOpen: true,
                run: () => void cycleThemeAndAnnounce(),
              },
            ]
          : []),
        {
          id: shellSettingsCommandId,
          label: 'Settings',
          shortcut: 'Mod+Shift+Comma',
          enterHint: 'open settings',
          icon: 'lucide-settings',
          keywords: ['account', 'personal', 'preferences', 'workspace'],
          run: () => openSettings(),
        },
        {
          id: 'suite-keyboard-shortcuts',
          label: 'Keyboard shortcuts',
          shortcut: 'Shift+Slash',
          enterHint: 'show shortcuts',
          icon: 'lucide-keyboard',
          keywords: ['hotkeys', 'keys', 'help'],
          run: () => openAreaShortcuts(),
        },
      ],
    },
  ]),
)
onScopeDispose(unregisterSuiteCommands)

useKeyboardShortcut({
  combo: 'Mod+Shift+K',
  description: 'Cycle theme',
  group: 'Suite',
  enabled: canChangeTheme,
  allowInInput: true,
  allowInDialog: true,
  handler: () => void cycleThemeAndAnnounce(),
})

const contentSource = inject(PALETTE_SEARCH_KEY, null)
const contentSearchActive = computed(
  () =>
    contentSource !== null &&
    !mailSearchActive.value &&
    !calendarSearchActive.value &&
    activeApp.value !== 'meet',
)
const contentLabel = computed(() => contentSource?.label() ?? '')
const contentInput = ref<string | false>(false)
const debouncedContentInput = refDebounced(contentInput, 180)
const contentSearch = contentSource?.use(() =>
  contentInput.value === false ? false : debouncedContentInput.value,
)
const meetInput = ref<InputOf<typeof api.meet.rooms.search> | false>(false)
const calendarInput = ref<InputOf<typeof api.calendar.events.search> | false>(false)
const debouncedMeetInput = refDebounced(meetInput, 180)
const debouncedCalendarInput = refDebounced(calendarInput, 180)
const meetSearch = useQuery(api.meet.rooms.search, () =>
  meetInput.value === false ? false : debouncedMeetInput.value,
)
const calendarSearch = useQuery(api.calendar.events.search, () =>
  calendarInput.value === false ? false : debouncedCalendarInput.value,
)
const normalizedQuery = computed(() => query.value.trim().toLowerCase())
const searchWords = computed(() => query.value.trim())
const mailSearchWords = computed(() => parseMailSearchQuery(query.value.trim()).text ?? '')
const appQuery = computed(() => normalizedQuery.value.replace(/^>\s*/, '').trim())
const meetResults = computed<MeetResult[]>(() => {
  if (activeApp.value !== 'meet' || !Array.isArray(meetSearch.data)) return []
  return meetSearch.data.slice(0, 20).map((meeting) => ({
    ...meeting,
    title: meeting.title || meeting.name,
    resultType: 'meeting' as const,
  }))
})
const contentResults = computed<ContentResult[]>(() => {
  if (!contentSearchActive.value || contentInput.value === false || !contentSearch) return []
  return contentSearch.results.map((result) => ({ ...result, resultType: 'content' as const }))
})
const calendarResults = computed<CalendarSearchResultItem[]>(() => {
  if (activeApp.value !== 'calendar' || !Array.isArray(calendarSearch.data)) return []
  return calendarSearch.data.map((event) => ({
    ...event,
    resultType: 'calendar-event' as const,
  }))
})
const minimumQuery = computed(() =>
  calendarSearchActive.value ? calendarMinimumQueryLength : minimumQueryLength,
)

const hasOtherSections = computed(
  () => filteredCommands.value.length > 0 || mailSuggestions.value.length > 0,
)

const resultsLabel = (label: string) => (hasOtherSections.value ? label : undefined)

const contextSearchLabel = computed(
  () =>
    ({
      meet: 'Meet',
      mail: 'Mail',
      calendar: 'Calendar',
    })[activeApp.value] ?? (contentSearchActive.value ? contentLabel.value : undefined),
)
const palettePlaceholder = computed(() => {
  if (navigationMode.value) return 'Switch apps'
  if (contextSearchLabel.value) return `Search in ${contextSearchLabel.value}`
  return 'Type a command'
})
const apps = computed<AreaSwitchItem[]>(() =>
  props.areas.map((area) => ({ area, label: area.label() })),
)
const filteredApps = computed(() => {
  if (mailSearchActive.value && mailAppliedFilters.value.length) return []
  if (!appQuery.value) return apps.value
  return apps.value.filter((app) =>
    `${app.label} ${app.area.id}`.toLowerCase().includes(appQuery.value),
  )
})
const exactApps = computed(() =>
  appQuery.value
    ? filteredApps.value.filter(
        (app) => app.label.toLowerCase() === appQuery.value || app.area.id === appQuery.value,
      )
    : [],
)
const remainingApps = computed(() =>
  filteredApps.value.filter((app) => !exactApps.value.includes(app)),
)
const filteredCommands = computed(() => {
  if (
    navigationMode.value ||
    mailSearchOnly.value ||
    (mailSearchActive.value && mailAppliedFilters.value.length)
  )
    return []
  const registered = root.paletteGroups.flatMap((group) => group.commands)
  const pageOffersSettings = registered.some(
    (command) => command.id !== shellSettingsCommandId && command.label === 'Settings',
  )
  const commands = pageOffersSettings
    ? registered.filter((command) => command.id !== shellSettingsCommandId)
    : registered
  return commands
    .filter(
      (command) =>
        !normalizedQuery.value ||
        [command.label, command.description, ...(command.keywords ?? [])]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(normalizedQuery.value),
    )
    .sort((a, b) => commandRank(a) - commandRank(b))
})

function commandRank(command: PaletteCommand) {
  if (/-(new|create|compose|start|schedule|upload)(-|$)/.test(command.id)) return 0
  if (command.id.includes('settings') || command.id.includes('theme')) return 2
  return 1
}

function enterHint(value: unknown) {
  if (!value || typeof value !== 'object')
    return mailSearchAsked.value ? 'to see all results' : 'to open'
  const item: object =
    'id' in value
      ? (filteredCommands.value.find((command) => command.id === value.id) ?? value)
      : value
  if ('resultType' in item) {
    if (item.resultType === 'mail') return 'to view thread'
    if (item.resultType === 'mail-search-page') return 'to see all results'
    if (item.resultType === 'mail-contact') return 'to choose contact'
    if (item.resultType === 'mail-filter-suggestion') return 'to apply filter'
    if (item.resultType === 'meeting') return 'to open meeting'
    if (item.resultType === 'calendar-event') return 'to view event'
  }
  if ('run' in item) {
    const label = 'label' in item ? String(item.label) : 'command'
    if ('enterHint' in item && item.enterHint) return `to ${String(item.enterHint)}`
    return `to run ${label}`
  }
  if ('area' in item && 'label' in item) return `to switch to ${String(item.label)}`
  return 'to open'
}

const mailSearchQuery = computed(() => {
  const query = { ...mailFilter.value }
  if (mailSearchesAllAccounts.value) query.all_accounts = '1'
  return query
})
const mailSearchLocation = (): RouteLocationRaw =>
  mailSearchRoute(userStore().accountId, mailSearchQuery.value)

async function applyMailQuickFilter(option: MailFilterOption) {
  if (option.value) {
    applyMailFilter(option.key, option.value)
    return
  }
  if (!option.operator) return
  await selectInPaletteInput(useMailOperator(option.operator))
}

watch(
  [meetResults, contentResults, calendarResults, mailResults, mailSuggestions],
  async (groups) => {
    if (!root.paletteOpen || mailSearchOnly.value || !groups.some((items) => items.length)) return
    await nextTick()
    const input = paletteInputEl()
    if (!input) return
    const activeItem = paletteInput.value?.$el
      .closest('[data-slot="command-palette"]')
      ?.querySelector('[data-slot="command-palette-item"][data-state="active"]')
    if (activeItem) return
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
  },
  { flush: 'post' },
)

watch(
  [query, mailAppliedFilters, mailAllAccounts, showFilters, calendarFilterParams],
  ([value]) => {
    if (hasFilterPanel.value && showFilters.value) return
    const text = value.trim()
    cancelSearches()
    if (navigationMode.value) {
      resetSearches()
      return
    }

    if (mailSearchActive.value) {
      searchMail(value, userStore().accountId)
      return
    }

    if (
      text.length < minimumQuery.value &&
      !(calendarSearchActive.value && calendarIsNarrowed.value)
    ) {
      resetSearches()
      return
    }

    if (activeApp.value === 'meet') {
      meetInput.value = { q: text }
    } else if (calendarSearchActive.value) {
      calendarInput.value = {
        account: String(route.params.accountId || ''),
        text,
        limit: CALENDAR_RESULT_LIMIT,
        time_zone: userTimeZone(),
        filters: calendarFilterParams.value,
      }
    } else if (contentSearchActive.value) {
      contentInput.value = text
    } else {
      resetSearches()
    }
  },
)

watch(
  () => root.paletteOpen,
  (open) => {
    if (!open) return

    showFilters.value = false
    query.value = ''
    mailAppliedFilters.value = []
    resetCalendarFilters()
    resetSearches()
    if (isMailSearchRoute.value) {
      query.value = typeof route.query.text === 'string' ? route.query.text : ''
      mailAllAccounts.value = route.query.all_accounts != null
      const filters: Record<string, string> = {}
      for (const [key, value] of Object.entries(route.query)) {
        if (key !== 'text' && key !== 'all_accounts' && typeof value === 'string')
          filters[key] = value
      }
      setMailFilters(filters)
    }
  },
)

const isSearching = computed(() => {
  if (mailSearchActive.value) return mailSearchPending.value
  return (
    meetSearch.isFetching ||
    calendarSearch.isFetching ||
    Boolean(contentSearch?.isFetching) ||
    contentInput.value !== debouncedContentInput.value ||
    JSON.stringify(meetInput.value) !== JSON.stringify(debouncedMeetInput.value) ||
    JSON.stringify(calendarInput.value) !== JSON.stringify(debouncedCalendarInput.value)
  )
})

// A mail search that has come back, empty or failed: it offers ways on rather than a bare line.
const mailSearchSettled = computed(
  () =>
    mailSearchActive.value &&
    !navigationMode.value &&
    !mailOperatorContext.value &&
    !mailSearchPending.value &&
    !!(query.value.trim() || mailAppliedFilters.value.length),
)
const mailSearchEmpty = computed(() =>
  mailSearchEmptyState({
    text: query.value.trim(),
    filtered: !!mailAppliedFilters.value.length,
    account: searchedOnlyAccount(mailSearchesAllAccounts.value),
    removeFilters: () => {
      mailAppliedFilters.value = []
    },
    searchAllAccounts: () => {
      mailAllAccounts.value = true
    },
  }),
)

const emptyMessage = computed(() => {
  const text = query.value.trim()
  if (navigationMode.value) return `No app matches "${appQuery.value}"`
  if (mailOperatorContext.value) return mailOperatorContext.value.prompt
  if (
    !mailSearchActive.value &&
    text &&
    text.length < minimumQuery.value &&
    contextSearchLabel.value
  )
    return `Type more to search ${contextSearchLabel.value}`
  if (!contextSearchLabel.value) return `No commands match "${text}"`
  if (isSearching.value) return 'Searching…'
  if (calendarFilterAsked.value && !text) return 'No events match these filters'
  return `No results for "${text}"`
})

function resetSearches() {
  cancelSearches()
  resetMailSearch()
}

function cancelSearches() {
  meetInput.value = false
  calendarInput.value = false
  contentInput.value = false
  meetSearch.cancel()
  calendarSearch.cancel()
  contentSearch?.cancel()
  cancelMailSearch()
}

function handleMailFilterBackspace(event: KeyboardEvent) {
  if (query.value || !mailAppliedFilters.value.length || (!event.metaKey && !event.ctrlKey)) return
  event.preventDefault()
  mailAppliedFilters.value = mailAppliedFilters.value.slice(0, -1)
}

function handlePaletteEnter(event: KeyboardEvent) {
  const checkedEventTarget = event.currentTarget
  if (!(checkedEventTarget instanceof HTMLElement)) return

  if (event.key !== 'Enter') return
  const activeItem = mailSearchOnly.value
    ? null
    : checkedEventTarget.querySelector<HTMLElement>(
        '[data-slot="command-palette-item"][data-state="active"]',
      )

  if (event.metaKey || event.ctrlKey) {
    if (!activeItem) return
    event.preventDefault()
    event.stopPropagation()
    openSelectionInNewTab = true
    activeItem.click()
    return
  }

  if (activeItem || !mailSearchAsked.value) return
  event.preventDefault()
  event.stopPropagation()
  void openMailSearchPage()
}

async function goToMailSearch() {
  rememberMailSearch()
  const location = mailSearchLocation()
  if (isMobile.value && isMailSearchRoute.value) await router.replace(location)
  else await router.push(location)
}

function leaveMobileSearch() {
  root.paletteOpen = false
  if (mailHasSearchQuery.value) return
  if (window.history.state?.back) history.back()
  else router.replace('/mail')
}

async function openMailSearchPage() {
  await goToMailSearch()
  root.paletteOpen = false
}

function isPaletteItem(value: CommandPaletteValue): value is PaletteItem {
  return typeof value === 'object' && value !== null
}

async function selectItem(value: CommandPaletteValue, event: CommandPaletteSelectEvent) {
  if (!isPaletteItem(value)) return
  const item = value
  const originalEvent = event.detail.originalEvent
  const openInNewTab = openSelectionInNewTab || originalEvent.metaKey || originalEvent.ctrlKey
  openSelectionInNewTab = false
  if ('resultType' in item && item.resultType === 'mail-contact') {
    event.preventDefault()
    selectMailContact(item)
    return
  }
  if ('resultType' in item && item.resultType === 'mail-filter-suggestion') {
    event.preventDefault()
    selectMailFilterSuggestion(item)
    return
  }
  if ('resultType' in item && item.resultType === 'mail-recent-search') {
    event.preventDefault()
    restoreMailSearch(item)
    return
  }
  if ('resultType' in item && item.resultType === 'mail-search-page') {
    if (openInNewTab) {
      window.open(router.resolve(mailSearchLocation()).href, '_blank', 'noopener')
      return
    }
    await goToMailSearch()
    return
  }
  if ('run' in item) {
    if (item.keepOpen) event.preventDefault()
    await item.run({ query: query.value })
    return
  }
  if ('area' in item) {
    if (openInNewTab) {
      window.open(router.resolve(item.area.to).href, '_blank', 'noopener')
      return
    }
    await router.push(item.area.to)
    return
  }
  let location: RouteLocationRaw
  if (item.resultType === 'mail') {
    rememberMailSearch()
    location = {
      name: 'mail-mail',
      params: {
        accountId: item.account,
        mailbox: 'search',
        threadID: item.thread_id,
      },
      query: mailSearchQuery.value,
    }
  } else if (item.resultType === 'calendar-event') {
    const start = eventStartLocal(item)
    const calendarRoute = [
      'calendar-month',
      'calendar-week',
      'calendar-day',
      'calendar-agenda',
    ].includes(String(route.name))
      ? String(route.name)
      : 'calendar-month'
    location = {
      name: calendarRoute,
      params: {
        accountId: route.params.accountId || item.account,
        year: start.year(),
        month: start.month() + 1,
        day: start.date(),
      },
      query: {
        event: item.master_id || item.id,
        recurrence: item.recurrence_id || undefined,
        account: item.account || undefined,
      },
    }
  } else if (item.resultType === 'content') {
    location = item.to
  } else {
    location = { name: 'meet-meeting', params: { meetingId: item.name } }
  }
  const href = router.resolve(location).href
  if (openInNewTab) {
    window.open(href, '_blank', 'noopener')
  } else {
    await router.push(location)
  }
}

onScopeDispose(() => {
  resetSearches()
})
</script>

<style>
.palette-command-shortcut [data-slot='key'] {
  height: 1.25rem;
  min-width: 1.25rem;
  padding-inline: 0.25rem;
}

[data-slot='command-palette-item'][data-state='active']
  .palette-command-shortcut
  [data-slot='key'] {
  background-color: var(--surface-base);
}

.mail-search-filters
  + [data-slot='command-palette-list']
  > [data-slot='command-palette-group']:first-child {
  margin-top: 0;
}

@media (min-width: 768px) {
  [data-position='top']:has(> .dialog-content > [data-slot='command-palette']) {
    padding-top: 16vh;
  }
}

@media (max-width: 767px) {
  .dialog-overlay:has(+ .dialog-scroll-container .mail-mobile-search-page) {
    visibility: hidden;
  }

  .dialog-scroll-container:has(.mail-mobile-search-page) {
    bottom: 0;
    overflow: hidden;
  }

  .dialog-scroll-container:has(.mail-mobile-search-page) > div {
    height: 100%;
    align-items: stretch;
    padding: env(safe-area-inset-top) 0 0;
  }

  .dialog-content:has(> .mail-mobile-search-page) {
    height: 100%;
    max-width: none;
    margin: 0;
    border-radius: 0;
    background-color: var(--surface-base);
    box-shadow: none;
  }

  .mail-mobile-search-page {
    height: 100%;
    max-height: none;
    background-color: var(--surface-base);
  }

  .dialog-content:has(> .mail-mobile-search-page)[data-state='open'] {
    animation: mail-search-page-in 100ms ease-out;
  }

  .dialog-content:has(> .mail-mobile-search-page)[data-state='closed'] {
    animation: mail-search-page-in 150ms ease-in reverse;
  }

  @keyframes mail-search-page-in {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }

  .mail-mobile-search-page [data-slot='command-palette-input'] {
    gap: 8px;
    padding-inline: 12px;
    height: 56px;
  }

  .mail-mobile-search-page [data-slot='command-palette-input'] input {
    padding-block: 0;
    padding-inline: 12px;
    align-self: stretch;
  }

  .mail-mobile-search-page .mail-search-filters > span,
  .mail-mobile-search-page .mail-search-filters > button:not(.mail-search-clear) {
    height: 32px !important;
    font-size: 14px;
  }

  .mail-mobile-search-page [data-slot='command-palette-item'] {
    margin-inline: 0;
    padding: 10px 20px;
  }

  .mail-mobile-search-page [data-slot='command-palette-group-label'] {
    padding-inline: 20px;
  }

  .mail-mobile-search-page .mail-search-filters {
    gap: 8px;
    padding: 12px 20px;
  }

  .mail-mobile-search-page [data-slot='command-palette-footer'] {
    display: none;
  }

  .mail-mobile-search-page [data-slot='command-palette-item'][data-state='active'] {
    background-color: transparent;
  }

  .mail-mobile-search-page [data-slot='command-palette-item']:active {
    background-color: var(--surface-gray-2);
  }
}
</style>
