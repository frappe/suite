<template>
  <div
    ref="container"
    data-recipient-input
    class="relative flex min-h-7 w-full flex-1 cursor-text flex-wrap items-center gap-1.5 rounded-4 transition-colors"
    :class="{
      'bg-surface-gray-1 ring-outline-gray-3 ring-1 ring-inset': isDragOver && !isDragging,
    }"
    @keydown.capture="handleContainerKeydown"
    @dragover.prevent="isDragOver = true"
    @dragleave="isDragOver = false"
    @drop.prevent="handleDrop"
    @click="handleClick"
  >
    <button
      v-for="(v, i) in displayedRecipients"
      ref="tags"
      :key="v.email"
      class="bg-surface-gray-2 hover:bg-surface-gray-3 text-ink-gray-8 flex min-h-7 min-w-0 items-center gap-1.5 rounded-4 text-base transition-colors focus:outline-none"
      :class="{
        'px-2': isMobile,
        'pl-1.5 pr-1': !isMobile,
        'ring-outline-gray-3 ring-2': focusedTagIndex === i,
        'opacity-50': draggedEmail === v.email,
      }"
      :tabindex="isMobile ? -1 : undefined"
      :draggable="!isMobile"
      @mousedown="keepFieldFocus"
      @click="handleTagClick($event, i)"
      @focus="!isMobile && (focusedTagIndex = i)"
      @blur="focusedTagIndex = -1"
      @keydown.delete.stop="removeValueAt(i)"
      @dragstart="handleDragStart($event, v)"
      @dragend="handleDragEnd"
    >
      <Avatar :image="v.image" :label="v.display_name || v.email" size="xs" />
      <span class="truncate" :class="isMobile ? 'max-w-40' : 'max-w-60'">
        {{ v.display_name || v.email }}
      </span>
      <span
        v-if="!isMobile"
        class="text-ink-gray-5 hover:text-ink-gray-9 flex rounded-1 p-0.5"
        :aria-label="__('Remove {0}', [v.display_name || v.email])"
        @click.stop="removeValue(v.email)"
      >
        <span class="lucide-x size-3.5" aria-hidden="true" />
      </span>
    </button>
    <span v-if="hiddenCount" class="text-ink-gray-6 text-sm">+{{ hiddenCount }}</span>
    <Combobox
      v-model="input"
      v-model:open="showSuggestions"
      v-model:query="searchText"
      placeholder=""
      variant="ghost"
      :options
      :open-on-click="false"
      class="recipient-combobox border-none !bg-inherit !ring-0"
      :class="{ 'is-parked': isMobile && !isFocused }"
      inputmode="email"
      enterkeyhint="done"
      autocapitalize="none"
      autocorrect="off"
      spellcheck="false"
      @keydown.enter.capture="handleInlineEnter"
      @keydown.delete.capture.stop="handleDelete($event.target.value)"
      @paste="handlePaste"
      @focusin="isSearchFocused = true"
      @focusout="handleFieldBlur"
      @update:selected-option="nextTick(setFocus)"
    >
      <template #suffix> <span /> </template>
      <template #item-prefix="{ item, query }">
        <Avatar :image="item.image" :label="item.display_name || item.email || query" size="lg" />
      </template>
      <template #item-label="{ item }">
        <ContactOption
          :contact="{ email: item.email, display_name: item.display_name }"
          :query="searchText"
        />
      </template>
      <template #item-create="{ item, query }">
        <div class="min-w-0">
          <div class="text-ink-gray-8 truncate">{{ query }}</div>
          <div v-if="item.disabled" class="text-p-sm text-ink-gray-5 truncate">
            {{ __('Not a valid email address') }}
          </div>
        </div>
      </template>
    </Combobox>

    <Teleport v-if="suggestionsTo" :to="suggestionsTo">
      <ul v-if="inlineSuggestions.length" ref="suggestionList">
        <li v-for="option in inlineSuggestions" :key="option.email">
          <button
            class="hover:bg-surface-gray-2 flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm"
            @mousedown.prevent
            @click="pickSuggestion(option)"
          >
            <Avatar :image="option.image" :label="option.display_name || option.email" size="lg" />
            <ContactOption :contact="option" :query="searchText" />
          </button>
        </li>
      </ul>
    </Teleport>

    <Popover
      v-model:open="isMenuOpen"
      trigger="manual"
      :reference="menuAnchor"
      :auto-focus="false"
      :bare="isMobile"
      align="start"
    >
      <div
        class="min-w-52 max-w-72 p-1 sm:min-w-44"
        :class="{ 'bg-surface-elevation-2 rounded-[24px] border shadow-xl': isMobile }"
      >
        <div
          v-if="menuRecipient"
          class="flex items-center gap-2.5 px-2.5 py-2.5 sm:gap-2 sm:px-2 sm:py-1.5"
        >
          <Avatar
            :image="menuRecipient.image"
            :label="menuRecipient.display_name || menuRecipient.email"
            size="xl"
          />
          <ContactOption :contact="menuRecipient" size="md" />
        </div>
        <div class="border-outline-elevation-2 -mx-1 my-1 border-t" />
        <button
          v-for="item in menuOptions"
          :key="item.label"
          class="active:bg-surface-gray-2 sm:hover:bg-surface-gray-2 flex w-full items-center rounded-8 px-2.5 py-2 text-base sm:h-7 sm:rounded-4 sm:px-2 sm:py-0"
          :class="item.theme === 'red' ? 'text-ink-red-6' : 'text-ink-gray-8'"
          @mousedown="keepFieldFocus"
          @click="runMenuOption(item)"
        >
          {{ item.label }}
        </button>
      </div>
    </Popover>
  </div>
</template>

<script setup lang="ts">
import { onClickOutside, refDebounced, useResizeObserver } from '@vueuse/core'
import { Avatar, Combobox, Popover } from 'frappe-ui'
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'

import { api, client, useQuery } from '@/api'
import ContactOption from '@/apps/mail/components/Controls/ContactOption.vue'
import { type DraftRecipient } from '@/apps/mail/types'
import { isEmail } from '@/apps/mail/utils'
import { injectAccountScope } from '@/apps/mail/utils/accountScope'
import { useScreenSize } from '@/apps/mail/utils/composables'
import { RECIPIENT_FIELDS, type RecipientField } from '@/apps/mail/utils/recipientFields'

const emit = defineEmits<{
  showCcBcc: []
  move: [recipient: DraftRecipient, from: RecipientField, to: RecipientField]
}>()

const {
  field,
  suggestionsTo = null,
  movable = true,
} = defineProps<{
  field: RecipientField
  suggestionsTo?: HTMLElement | null
  movable?: boolean
}>()

const selectedRecipients = defineModel<DraftRecipient[]>({ default: () => [] })

const { isMobile } = useScreenSize()
const { accountId } = injectAccountScope()

const containerRef = useTemplateRef('container')
const tagsRef = useTemplateRef('tags')
const suggestionListRef = useTemplateRef('suggestionList')

const input = ref<string | number | null | undefined>('')
const focusedTagIndex = ref(-1)
const isClicked = ref(false)
const isSearchFocused = ref(false)

const isFocused = computed(() => isClicked.value || isSearchFocused.value)

const isCollapsed = computed(() => isMobile.value && !isFocused.value)
const visibleCount = ref(Number.POSITIVE_INFINITY)
const isMeasuring = ref(false)

const displayedRecipients = computed(() => {
  const all = selectedRecipients.value ?? []
  if (!isCollapsed.value || isMeasuring.value) return all
  return all.slice(0, Math.max(1, visibleCount.value))
})

const hiddenCount = computed(
  () => (selectedRecipients.value?.length ?? 0) - displayedRecipients.value.length,
)

const CHIP_GAP = 8
const COUNTER_WIDTH = 28

const measureFit = async () => {
  if (!isCollapsed.value || isMeasuring.value) return

  const all = selectedRecipients.value ?? []
  if (all.length < 2) {
    visibleCount.value = all.length
    return
  }

  isMeasuring.value = true
  await nextTick()

  const available = containerRef.value?.clientWidth ?? 0
  const chips = tagsRef.value ?? []

  let used = 0
  let fit = 0
  for (const chip of chips) {
    const next = used + (fit ? CHIP_GAP : 0) + chip.offsetWidth
    if (fit && next > available) break
    used = next
    fit++
  }
  while (fit > 1 && fit < chips.length && used + CHIP_GAP + COUNTER_WIDTH > available) {
    used -= CHIP_GAP + chips[--fit].offsetWidth
  }

  visibleCount.value = fit
  isMeasuring.value = false
}

watch([() => selectedRecipients.value?.map((r) => r.email).join(), isCollapsed], measureFit, {
  flush: 'post',
})

let measuredWidth = 0
useResizeObserver(containerRef, ([entry]) => {
  const { width } = entry.contentRect
  if (width === measuredWidth) return
  measuredWidth = width
  measureFit()
})

onClickOutside(containerRef, () => (isClicked.value = false), { ignore: [suggestionListRef] })

const selectedEmails = computed(() => selectedRecipients.value.map((v) => v.email))

const searchText = ref('')
const showSuggestions = ref(false)

watch(searchText, (text) => {
  if (!text) showSuggestions.value = false
})

watch(showSuggestions, (open) => {
  if (open && (!searchText.value || suggestionsTo)) showSuggestions.value = false
})

const typedRecipient = computed<DraftRecipient | null>(() => {
  const email = searchText.value.trim()
  if (!isEmail(email)) return null
  if (selectedEmails.value.some((v) => v.toLowerCase() === email.toLowerCase())) return null
  return { email }
})

type ContactSuggestion = (typeof contacts.value)[number]
const inlineSuggestions = computed(() => {
  if (!suggestionsTo || !isFocused.value) return []

  const contacts = options.value.filter(
    (option): option is ContactSuggestion => 'email' in option && typeof option.email === 'string',
  )
  const typed = typedRecipient.value
  const isSuggested = contacts.some((c) => c.email.toLowerCase() === typed?.email.toLowerCase())

  return (typed && !isSuggested ? [typed, ...contacts] : contacts).slice(0, 5)
})

const commitTyped = () => {
  const typed = typedRecipient.value
  if (!typed) return false

  selectedRecipients.value.push(typed)
  searchText.value = ''
  input.value = ''
  return true
}

const handleInlineEnter = (e: KeyboardEvent) => {
  if (!suggestionsTo || !typedRecipient.value) return
  e.preventDefault()
  e.stopPropagation()
  commitTyped()
  nextTick(setFocus)
}

const handleFieldBlur = () => {
  isSearchFocused.value = false
  if (suggestionsTo) commitTyped()
}

const pickSuggestion = (option: DraftRecipient) => {
  selectedRecipients.value.push(option)
  searchText.value = ''
  input.value = ''
  nextTick(setFocus)
}

const handleDelete = (currentValue: string) => {
  if (!currentValue && selectedRecipients.value.length) tagsRef.value?.at(-1)?.focus()
}

const handlePaste = (e: ClipboardEvent) => {
  e.preventDefault()
  const pastedText = e.clipboardData?.getData('text') || ''
  if (pastedText) addValues(pastedText)
  input.value = ''
}

const setFocus = () => containerRef.value?.querySelector('input')?.focus()
const handleClick = () => {
  isClicked.value = true
  setFocus()
  nextTick(setFocus)
}
defineExpose({ setFocus })

const handleContainerKeydown = (e: KeyboardEvent) => {
  const inputEl = containerRef.value?.querySelector('input') ?? null
  const isInputFocused = document.activeElement === inputEl
  const isAtInputStart = inputEl?.selectionStart === 0 && inputEl?.selectionEnd === 0

  if (e.key === 'ArrowLeft') {
    if (isInputFocused && isAtInputStart && selectedRecipients.value.length) {
      e.preventDefault()
      tagsRef.value?.at(-1)?.focus()
    } else if (focusedTagIndex.value > 0) {
      e.preventDefault()
      tagsRef.value?.[focusedTagIndex.value - 1]?.focus()
    }
  }

  if (e.key === 'ArrowRight' && focusedTagIndex.value >= 0) {
    e.preventDefault()
    const nextIndex = focusedTagIndex.value + 1
    const target = tagsRef.value?.[nextIndex] ?? inputEl
    target?.focus()
  }
}

const keepFieldFocus = (e: MouseEvent) => {
  if (isMobile.value) e.preventDefault()
}

const handleTagClick = (e: MouseEvent, i: number) => {
  const checkedEventTarget = e.currentTarget
  if (!(checkedEventTarget instanceof Element)) return

  e.stopPropagation()
  if (!isMobile.value) focusedTagIndex.value = i
  openMenu(displayedRecipients.value[i], checkedEventTarget)
}

const menuRecipient = ref<DraftRecipient | null>(null)
const isMenuOpen = ref(false)
const menuAnchor = ref<Element | undefined>()

const openMenu = (recipient?: DraftRecipient, anchor?: Element) => {
  if (!recipient) return
  if (!recipient.display_name) void nameRecipient(recipient.email)

  menuRecipient.value = recipient
  menuAnchor.value = anchor
  isMenuOpen.value = true
}

const runMenuOption = (item: { onClick?: () => void }) => {
  isMenuOpen.value = false
  item.onClick?.()
}

const FIELD_LABELS: Record<RecipientField, string> = {
  to: __('To'),
  cc: __('Cc'),
  bcc: __('Bcc'),
}

const menuOptions = computed<{ label: string; theme?: 'red'; onClick: () => void }[]>(() => {
  const recipient = menuRecipient.value
  if (!recipient) return []

  return [
    ...RECIPIENT_FIELDS.filter((target) => movable && target !== field).map((target) => ({
      label: __('Move to {0}', [FIELD_LABELS[target]]),
      onClick: () => {
        if (target !== 'to') emit('showCcBcc')
        emit('move', recipient, field, target)
      },
    })),
    {
      label: __('Remove'),
      theme: 'red' as const,
      onClick: () => removeValue(recipient.email),
    },
  ]
})

const removeValueAt = (i: number) => {
  selectedRecipients.value.splice(i, 1)
  nextTick(() => {
    if (!tagsRef.value?.length) setFocus()
    else tagsRef.value[Math.min(i, tagsRef.value.length - 1)]?.focus()
  })
}

watch(input, (val) => typeof val === 'string' && addValues(val))

const addValues = (values: string) => {
  if (!values) return

  const validValues = values
    .split(/[\n,]+/)
    .map((v) => v.trim())
    .filter((v) => isEmail(v) && !selectedEmails.value.includes(v))
  if (!validValues.length) return

  validValues.forEach(addValue)
  input.value = ''
}

const addValue = (value: string) => {
  const contact = contacts.value.find((c) => c.email === value)
  if (contact) return selectedRecipients.value.push(contact)
  selectedRecipients.value.push({ email: value })
  void nameRecipient(value)
}

const nameRecipient = async (email: string) => {
  if (!accountId.value) return
  const found = await client
    .query(api.mail.contacts.suggest, { account: accountId.value, text: email })
    .catch(() => [])
  const match = found.find((option) => option.email.toLowerCase() === email.toLowerCase())
  if (!match?.name) return
  const named = { display_name: match.name, image: match.user_image ?? undefined }
  const i = selectedRecipients.value.findIndex((r) => r.email === email && !r.display_name)
  if (i !== -1) selectedRecipients.value.splice(i, 1, { ...selectedRecipients.value[i], ...named })
  if (menuRecipient.value?.email === email && !menuRecipient.value.display_name)
    menuRecipient.value = { ...menuRecipient.value, ...named }
}

const removeValue = (value: string) =>
  (selectedRecipients.value = selectedRecipients.value.filter((v) => v.email !== value))

const isDragging = ref(false)
const isDragOver = ref(false)

const draggedEmail = ref<string | null>(null)
let dragStartTimer: ReturnType<typeof setTimeout> | undefined
const handleDragStart = (e: DragEvent, recipient: DraftRecipient) => {
  e.dataTransfer?.setData('recipient', JSON.stringify({ recipient, from: field }))
  const chip = e.currentTarget instanceof HTMLElement ? e.currentTarget : null
  dragStartTimer = setTimeout(() => {
    emit('showCcBcc')
    isDragging.value = true
    draggedEmail.value = recipient.email
    focusedTagIndex.value = -1
    chip?.blur()
  })
}

const handleDragEnd = () => {
  clearTimeout(dragStartTimer)
  isDragging.value = false
  draggedEmail.value = null
  isDragOver.value = false
}

const handleDrop = (e: DragEvent) => {
  isDragOver.value = false
  const data = e.dataTransfer?.getData('recipient')
  if (!data) return

  let payload: unknown
  try {
    payload = JSON.parse(data)
  } catch {
    return
  }
  if (!payload || typeof payload !== 'object' || !('recipient' in payload) || !('from' in payload))
    return
  const { recipient, from } = payload
  if (from !== 'to' && from !== 'cc' && from !== 'bcc') return
  if (
    !recipient ||
    typeof recipient !== 'object' ||
    !('email' in recipient) ||
    typeof recipient.email !== 'string'
  )
    return
  const dropped: DraftRecipient = { email: recipient.email }
  if ('display_name' in recipient && typeof recipient.display_name === 'string')
    dropped.display_name = recipient.display_name
  if ('image' in recipient && typeof recipient.image === 'string') dropped.image = recipient.image
  emit('move', dropped, from, field)
}

const debouncedSearch = refDebounced(searchText, 200)
const suggestions = useQuery(api.mail.contacts.suggest, () =>
  accountId.value && debouncedSearch.value && debouncedSearch.value === searchText.value
    ? { account: accountId.value, text: debouncedSearch.value }
    : false,
)
const contacts = computed(() =>
  (suggestions.data ?? []).map((option) => ({
    label: option.name || option.email,
    value: option.email,
    email: option.email,
    display_name: option.name ?? undefined,
    image: option.user_image ?? undefined,
  })),
)

const options = computed(() => {
  if (!searchText.value) return []
  return [
    ...(contacts.value.filter((option) => !selectedEmails.value.includes(option.email)) || []),
    {
      type: 'custom' as const,
      key: 'create-recipient',
      label: searchText.value,
      slot: 'create',
      disabled: !isEmail(searchText.value.trim()),
      condition: () => !contacts.value.length,
      onClick: ({ query }: { query: string }) => addValues(query),
    },
  ]
})
</script>

<style>
[data-recipient-input] .recipient-combobox:not(.is-parked) {
  flex: 1 1 6rem;
  min-width: 0;
}

[data-recipient-input] [data-slot='trigger'] {
  padding-left: 0;
}

[data-recipient-input] .recipient-combobox.is-parked {
  position: absolute !important;
  inset: 0 auto auto 0;
  height: 1px;
  width: 1px;
  overflow: hidden;
  opacity: 0;
}

[data-recipient-input] .recipient-combobox,
[data-recipient-input] [data-slot='trigger'],
[data-recipient-input] [data-slot='trigger']:focus-within {
  border-color: transparent !important;
  background-color: transparent !important;
  box-shadow: none !important;
  outline: none !important;
}

body:has(.recipient-combobox[data-state='open']) [data-slot='content'][data-selection] {
  @apply min-w-80;
}
</style>
