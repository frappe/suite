import { refDebounced } from '@vueuse/core'
import { computed, ref, watch, type Ref } from 'vue'

import { api, useQuery, type InputOf } from '@/api'
import {
  getMailChoiceOperator,
  getMailContactOperator,
  getMailSearchOperatorContext,
  parseMailSearchQuery,
} from '@/apps/mail/components/CommandPalette/searchQuery'
import type {
  MailContactSuggestion,
  MailFilterSuggestion,
  MailRecentSearch,
  MailSearchFilterBadge,
  MailSearchResult,
} from '@/apps/mail/components/CommandPalette/types'
import { useRecentMailSearches } from '@/apps/mail/composables/recentMailSearches'
import { FOLDER_ICON_COLOR_MAP } from '@/apps/mail/constants'
import { userStore } from '@/apps/mail/stores/user'
import { getIcon } from '@/apps/mail/utils'
import { utcDayEnd, utcDayStart } from '@/apps/mail/utils/datetime'
import { searchFolders } from '@/apps/mail/utils/searchFolders'

export interface MailFilterOption {
  key: string
  label: string
  operator?: string
  value?: string
}

const mailFilterOptions: MailFilterOption[] = [
  { key: 'inMailbox', label: 'Folder', operator: 'in' },
  { key: 'from', label: 'From', operator: 'from' },
  { key: 'to', label: 'To', operator: 'to' },
  { key: 'isRead', label: 'Unread', value: 'false' },
  { key: 'hasAttachment', label: 'With attachments', value: 'true' },
]

const RESULT_LIMIT = 10

export const EVERY_ACCOUNT = '*'

const INVERTIBLE_FILTERS = new Map<string, { true: string; false: string }>([
  ['hasAttachment', { true: 'attachments', false: 'no-attachments' }],
  ['isRead', { true: 'read', false: 'unread' }],
])

const FILTER_OPERATORS = new Map<string, string>([
  ['inMailbox', 'in'],
  ['from', 'from'],
  ['to', 'to'],
  ['cc', 'cc'],
  ['bcc', 'bcc'],
  ['with', 'with'],
  ['subject', 'subject'],
  ['after', 'after'],
  ['before', 'before'],
  ['hasAttachment', 'has'],
  ['isRead', 'is'],
])
const operatorFor = (key: string) => FILTER_OPERATORS.get(key) ?? key

export function useMailCommandPaletteSearch(query: Ref<string>, active: Ref<boolean>) {
  const appliedFilters = ref<MailSearchFilterBadge[]>([])
  let mailUser: ReturnType<typeof userStore> | undefined
  const getMailUser = () => (mailUser ??= userStore())

  const hasMultipleAccounts = computed(
    () => (getMailUser().userResource.data?.accounts?.length ?? 0) > 1,
  )
  const everyAccount = ref(false)
  const pickedAccount = ref<string>()
  const searchesAllAccounts = computed(() => everyAccount.value && hasMultipleAccounts.value)
  const searchedAccount = computed(() => pickedAccount.value ?? getMailUser().accountId)
  const scope = computed({
    get: () => (searchesAllAccounts.value ? EVERY_ACCOUNT : searchedAccount.value),
    set: (next: string) => {
      const held = folders.value.find(({ id }) => id === filterValues.value.inMailbox)?.slug
      everyAccount.value = next === EVERY_ACCOUNT
      pickedAccount.value =
        everyAccount.value || next === getMailUser().accountId ? undefined : next
      const folder = held && !pickedAccount.value && folders.value.find(({ slug }) => slug === held)
      if (folder) applyFilter('inMailbox', folder.id)
      else removeFilter('inMailbox')
    },
  })
  const pickedMailboxes = useQuery(api.mail.mailboxes.list, () =>
    active.value && pickedAccount.value ? { account: pickedAccount.value } : false,
  )
  const folders = computed(() =>
    searchFolders(
      searchesAllAccounts.value,
      pickedAccount.value ? pickedMailboxes.data : getMailUser().mailboxes.data,
    ),
  )

  const foldersInUse = computed(() => (active.value ? folders.value : undefined))
  watch(foldersInUse, () => {
    if (filterValues.value.inMailbox) applyFilter('inMailbox', filterValues.value.inMailbox)
  })

  const filterValues = computed(() =>
    Object.fromEntries(appliedFilters.value.map(({ key, value }) => [key, value])),
  )
  const filter = computed(() => ({
    ...filterValues.value,
    ...parseMailSearchQuery(query.value.trim()),
  }))
  const requestFilter = computed(() => {
    const values = { ...filter.value }
    if (filter.value.after) values.after = utcDayStart(filter.value.after)
    if (filter.value.before) values.before = utcDayEnd(filter.value.before)
    return values
  })

  const {
    recentSearches,
    rememberSearch: keepSearch,
    forgetSearch,
    clearRecentSearches,
    searchKey,
  } = useRecentMailSearches()

  const rememberSearch = () =>
    keepSearch({
      text: query.value.trim(),
      filters: filterValues.value,
      label: [query.value.trim(), ...appliedFilters.value.map(getFilterLabel)]
        .filter(Boolean)
        .join(' · '),
      account: searchesAllAccounts.value ? undefined : account.value,
    })

  const restoreSearch = (entry: MailRecentSearch) => {
    const { inMailbox, ...filters } = entry.filters
    const ranIn = searchesAllAccounts.value ? undefined : account.value
    const folderApplies = inMailbox && entry.account === ranIn
    setFilters(folderApplies ? { ...filters, inMailbox } : filters)
    query.value = entry.text
  }

  const operatorContext = computed(() =>
    active.value ? getMailSearchOperatorContext(query.value) : null,
  )
  const contactOperator = computed(() =>
    active.value ? getMailContactOperator(query.value) : null,
  )
  const choiceOperator = computed(() => (active.value ? getMailChoiceOperator(query.value) : null))

  const account = ref('')
  const searchInput = computed<InputOf<typeof api.mail.messages.search> | false>(() =>
    active.value &&
    account.value &&
    !operatorContext.value &&
    (query.value.trim() || appliedFilters.value.length)
      ? {
          account: account.value,
          filter: requestFilter.value,
          limit: RESULT_LIMIT,
          all_accounts: searchesAllAccounts.value,
        }
      : false,
  )
  const contactInput = computed<InputOf<typeof api.mail.contacts.suggest> | false>(() =>
    active.value && account.value && contactOperator.value?.partial
      ? { account: account.value, text: contactOperator.value.partial, limit: 5 }
      : false,
  )
  const debouncedSearch = refDebounced(searchInput, 180)
  const debouncedContacts = refDebounced(contactInput, 180)
  const searchResource = useQuery(api.mail.messages.search, () =>
    searchInput.value === false ? false : debouncedSearch.value,
  )
  const contactResource = useQuery(api.mail.contacts.suggest, () =>
    contactInput.value === false ? false : debouncedContacts.value,
  )
  const pending = computed(
    () =>
      searchInput.value !== false &&
      (JSON.stringify(searchInput.value) !== JSON.stringify(debouncedSearch.value) ||
        searchResource.isFetching ||
        searchResource.status === 'pending'),
  )
  const failed = computed(
    () => searchInput.value !== false && !pending.value && searchResource.status === 'error',
  )
  const retry = () => searchResource.refetch()
  const total = computed(() =>
    searchInput.value === false ? 0 : (searchResource.data?.total ?? 0),
  )
  const junkAndTrashResource = useQuery(api.mail.messages.junkAndTrashCount, () => {
    const input = debouncedSearch.value
    if (searchInput.value === false || !input) return false
    return { account: input.account, filter: input.filter, all_accounts: input.all_accounts }
  })
  const junkAndTrash = computed(() =>
    searchInput.value === false ? null : (junkAndTrashResource.data ?? null),
  )
  const results = computed<MailSearchResult[]>(() =>
    searchInput.value === false
      ? []
      : (searchResource.data?.rows ?? []).map((mail) => ({
          ...mail,
          account: mail.account ?? account.value,
          from_name: mail.from_name ?? undefined,
          attachments: mail.attachments.map((attachment) => ({
            ...attachment,
            filename: attachment.filename ?? '',
            disposition: attachment.disposition ?? '',
            file_url: null,
            cid: attachment.cid ?? undefined,
          })),
          mailboxes: mail.mailboxes.map((mailbox) => ({
            ...mailbox,
            mailbox_name: mailbox.mailbox_name ?? '',
          })),
          resultType: 'mail' as const,
        })),
  )
  const contactSuggestions = computed<MailContactSuggestion[]>(() => {
    if (!contactOperator.value?.partial || !Array.isArray(contactResource.data)) return []
    const partial = contactOperator.value.partial
    const contacts: MailContactSuggestion[] = contactResource.data.map((contact) => ({
      ...contact,
      name: contact.name ?? undefined,
      user_image: contact.user_image ?? undefined,
      value: contact.email,
      label: contact.name || contact.email,
      resultType: 'mail-contact' as const,
    }))
    if (
      !contacts.some(
        (contact: MailContactSuggestion) => contact.email.toLowerCase() === partial.toLowerCase(),
      )
    ) {
      contacts.push({
        resultType: 'mail-contact',
        value: partial,
        label: partial,
        email: partial,
      })
    }
    return contacts
  })
  const filterSuggestions = computed<MailFilterSuggestion[]>(() => {
    const operator = choiceOperator.value
    if (!operator) return []
    const partial = operator.partial.toLowerCase()
    if (operator.key === 'in') {
      return folders.value
        .filter((mailbox) => mailbox._name.toLowerCase().includes(partial))
        .map((mailbox) => ({
          resultType: 'mail-filter-suggestion' as const,
          value: mailbox.id,
          label: mailbox._name,
          filterKey: 'inMailbox',
          filterValue: mailbox.id,
          icon: getIcon(mailbox),
          iconClass: mailbox.color ? FOLDER_ICON_COLOR_MAP[mailbox.color] : undefined,
        }))
    }
    const choices =
      operator.key === 'has'
        ? [
            {
              value: 'attachment',
              label: 'With attachments',
              filterKey: 'hasAttachment',
              filterValue: 'true',
              icon: 'paperclip',
            },
            {
              value: 'no-attachment',
              label: 'Without attachments',
              filterKey: 'hasAttachment',
              filterValue: 'false',
              icon: 'ban',
            },
          ]
        : [
            {
              value: 'read',
              label: 'Read',
              filterKey: 'isRead',
              filterValue: 'true',
              icon: 'mail-open',
            },
            {
              value: 'unread',
              label: 'Unread',
              filterKey: 'isRead',
              filterValue: 'false',
              icon: 'mail',
            },
          ]
    return choices
      .filter(
        (choice) => choice.value.includes(partial) || choice.label.toLowerCase().includes(partial),
      )
      .map((choice) => ({
        resultType: 'mail-filter-suggestion' as const,
        ...choice,
      }))
  })
  const suggestions = computed(() => [...contactSuggestions.value, ...filterSuggestions.value])
  const availableFilterOptions = computed(() => {
    const applied = new Set(appliedFilters.value.map(({ key }) => key))
    return mailFilterOptions.filter(({ key }) => !applied.has(key))
  })

  function getFilterLabel(filter: MailSearchFilterBadge) {
    return `${operatorFor(filter.key)}:${filter.displayValue}`
  }

  function badgeFor(key: string, value: string): MailSearchFilterBadge {
    const answers = INVERTIBLE_FILTERS.get(key)
    if (answers) return { key, value, displayValue: answers[value === 'true' ? 'true' : 'false'] }
    if (key === 'inMailbox') return { key, value, displayValue: findMailbox(value)?._name ?? value }
    return { key, value, displayValue: value }
  }

  function applyFilter(key: string, value: string) {
    appliedFilters.value = [
      ...appliedFilters.value.filter((filter) => filter.key !== key),
      badgeFor(key, value),
    ]
  }

  function findMailbox(name: string) {
    const wanted = name.replace(/^"|"$/g, '')
    return folders.value.find(
      (mailbox) => mailbox.id === wanted || mailbox._name.toLowerCase() === wanted.toLowerCase(),
    )
  }

  function absorbQueryFilters() {
    let inMailbox: string | undefined
    const rest = query.value.trim().replace(/(^|\s)in:("[^"]*"|\S+)/gi, (token, lead, name) => {
      const mailbox = findMailbox(name)
      if (!mailbox) return token
      inMailbox = mailbox.id
      return lead
    })
    const { text = '', ...operators } = parseMailSearchQuery(rest.trim())
    if (inMailbox) operators.inMailbox = inMailbox
    if (!Object.keys(operators).length) return
    setFilters({ ...filterValues.value, ...operators })
    query.value = text
  }

  const canInvert = (key: string) => Boolean(INVERTIBLE_FILTERS.get(key))

  function invertFilter(key: string) {
    if (!INVERTIBLE_FILTERS.get(key)) return
    appliedFilters.value = appliedFilters.value.map((filter) =>
      filter.key === key ? badgeFor(key, filter.value === 'true' ? 'false' : 'true') : filter,
    )
  }

  function editFilter(key: string) {
    const filter = appliedFilters.value.find((entry) => entry.key === key)
    if (!filter) return null
    removeFilter(key)
    const operator = operatorFor(key)
    const value = /\s/.test(filter.displayValue) ? `"${filter.displayValue}"` : filter.displayValue
    const existing = findOperatorValue(operator)
    if (existing) {
      query.value = query.value.slice(0, existing.start) + value + query.value.slice(existing.end)
      return { start: existing.start, end: existing.start + value.length }
    }
    return appendOperator(operator, value)
  }

  function useOperator(operator: string) {
    return findOperatorValue(operator) ?? appendOperator(operator)
  }

  function findOperatorValue(operator: string) {
    const match = query.value.match(new RegExp(`(^|\\s)${operator}:("[^"]*"|\\S*)`, 'i'))
    if (match?.index == null) return null
    const start = match.index + match[1].length + operator.length + 1
    return { start, end: start + match[2].length }
  }

  function appendOperator(operator: string, value = '') {
    const text = query.value.trimEnd()
    const prefix = `${text}${text ? ' ' : ''}${operator}:`
    query.value = `${prefix}${value}`
    return { start: prefix.length, end: prefix.length + value.length }
  }

  function removeFilter(key: string) {
    appliedFilters.value = appliedFilters.value.filter((filter) => filter.key !== key)
  }

  function setFilters(filters: Record<string, string>) {
    appliedFilters.value = Object.entries(filters).map(([key, value]) => badgeFor(key, value))
  }

  function consumeFilterToken(value: string) {
    const match = value.match(
      /(?:^|\s)(in|from|to|cc|bcc|subject|after|before|has|is):(?:"[^"]+"|\S+)\s$/i,
    )
    if (!match || match.index == null) return false
    const token = match[0].trim()
    const separator = token.indexOf(':')
    if (token.slice(0, separator).toLowerCase() === 'in') {
      const mailbox = findMailbox(token.slice(separator + 1))
      if (!mailbox) return false
      applyFilter('inMailbox', mailbox.id)
      query.value = value.slice(0, match.index).trim()
      return true
    }
    const parsed = parseMailSearchQuery(token)
    const entry = Object.entries(parsed).find(([key]) => key !== 'text')
    if (!entry) return false
    const [key, filterValue] = entry
    applyFilter(key, filterValue)
    query.value = value.slice(0, match.index).trim()
    return true
  }

  function selectContact(contact: MailContactSuggestion) {
    const operator = contactOperator.value
    if (!operator) return
    applyFilter(operator.key, contact.email)
    query.value = query.value
      .replace(new RegExp(`(?:^|\\s)${operator.key}:[^\\s]*$`, 'i'), '')
      .trim()
  }

  function selectFilterSuggestion(suggestion: MailFilterSuggestion) {
    const operator = choiceOperator.value
    if (!operator) return
    applyFilter(suggestion.filterKey, suggestion.filterValue)
    query.value = query.value
      .replace(new RegExp(`(?:^|\\s)${operator.key}:[^\\s]*$`, 'i'), '')
      .trim()
  }

  function search(value: string, forAccount: string) {
    account.value = forAccount
    query.value = value
    consumeFilterToken(value)
  }
  function cancel() {
    searchResource.cancel()
    contactResource.cancel()
  }
  function reset() {
    account.value = ''
    cancel()
  }

  return {
    scope,
    searchedAccount,
    folders,
    appliedFilters,
    searchesAllAccounts,
    availableFilterOptions,
    filter,
    filterValues,
    pending,
    failed,
    retry,
    hasMultipleAccounts,
    operatorContext,
    results,
    suggestions,
    total,
    junkAndTrash,
    absorbQueryFilters,
    applyFilter,
    canInvert,
    editFilter,
    invertFilter,
    useOperator,
    removeFilter,
    setFilters,
    getFilterLabel,
    selectContact,
    selectFilterSuggestion,
    search,
    cancel,
    reset,
    recentSearches,
    rememberSearch,
    restoreSearch,
    forgetSearch,
    clearRecentSearches,
    searchKey,
  }
}
