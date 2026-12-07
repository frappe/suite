<template>
  <div class="flex flex-col gap-3">
    <Combobox
      ref="combobox"
      v-model:query="query"
      :model-value="null"
      class="w-full"
      size="md"
      :options="options"
      :loading="loading && !rows.length"
      :filterable="false"
      :disabled="disabled"
      :placeholder="fieldLabel"
      :empty-text="__('No people or groups found')"
      :aria-label="fieldLabel"
      @update:open="onOpen"
      @keydown.delete.capture="focusLastChip"
    >
      <template #item-person="{ item }">
        <div class="flex min-w-0 items-center gap-2.5">
          <Avatar
            v-if="item.kind === 'user'"
            size="lg"
            :image="item.image ?? undefined"
            :label="item.label"
          />
          <span
            v-else
            class="flex size-7 shrink-0 items-center justify-center rounded-full bg-surface-gray-2 text-ink-gray-6"
            aria-hidden="true"
          >
            <span :class="[item.kind === 'email' ? 'lucide-mail' : 'lucide-users', 'size-4']" />
          </span>
          <span class="min-w-0">
            <span class="flex min-w-0 items-center gap-1.5">
              <span class="truncate text-ink-gray-8">{{ item.label }}</span>
              <Badge
                v-if="item.isGuest"
                :label="__('Guest')"
                theme="gray"
                variant="subtle"
                size="sm"
                class="shrink-0"
              />
            </span>
            <span class="block truncate text-p-sm text-ink-gray-5">{{ item.description }}</span>
          </span>
        </div>
      </template>
    </Combobox>

    <ul
      v-if="staged.length"
      ref="chips"
      class="flex flex-wrap gap-1.5"
      :aria-label="__('People to add')"
    >
      <li v-for="person in staged" :key="person.principal" class="min-w-0 max-w-full">
        <button
          type="button"
          class="flex h-8 min-w-0 max-w-full items-center gap-1.5 rounded-full bg-surface-gray-2 pl-2.5 pr-2 text-base text-ink-gray-8 transition-colors hover:bg-surface-gray-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-outline-gray-3"
          :aria-label="__('Remove {0}', [person.label])"
          :title="person.kind === 'user' ? person.principal : undefined"
          :disabled="disabled"
          @click="unstage(person.principal)"
          @keydown.delete.prevent="unstage(person.principal)"
          @keydown.backspace.prevent="unstage(person.principal)"
        >
          <span
            :class="[
              { user: 'lucide-user', group: 'lucide-users', email: 'lucide-mail' }[person.kind],
              'size-4 shrink-0 text-ink-gray-6',
            ]"
            aria-hidden="true"
          />
          <span class="max-w-60 truncate">{{ person.label }}</span>
          <span class="lucide-x size-4 shrink-0 text-ink-gray-6" aria-hidden="true" />
        </button>
      </li>
    </ul>

    <div v-if="staged.length" class="flex flex-wrap items-center justify-end gap-2">
      <Checkbox
        v-if="staged.some((person) => person.kind === 'user')"
        :model-value="notify"
        class="mr-auto"
        :label="__('Notify by email')"
        size="sm"
        @update:model-value="notify = Boolean($event)"
      />
      <Dropdown :options="roleChoices" align="end">
        <Button
          variant="ghost"
          icon-right="lucide-chevron-down"
          class="shrink-0"
          :disabled="disabled"
          :aria-label="__('Access for people you add: {0}', [__(roleLabel(role))])"
        >
          {{ __(roleLabel(role)) }}
        </Button>
      </Dropdown>
      <Button :label="__('Cancel')" :disabled="disabled" @click="cancel" />
      <Button variant="solid" :label="__('Share')" :loading="disabled" @click="submit" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { useDebounceFn } from '@vueuse/core'
import { Avatar, Badge, Button, Checkbox, Combobox, Dropdown } from 'frappe-ui'
import { computed, nextTick, onMounted, onUnmounted, ref, useTemplateRef, watch } from 'vue'

import { api, client } from '@/api'
import { groupPrincipal, roleLabel } from '@/apps/drive/client/grants'
import { DRIVE_ROLES } from '@/apps/drive/client/types'
import { translate as __ } from '@/platform/translation'
import type { PeopleGetOutput } from '@/platform/transport/generated'

import { roleMenu } from './shareMenu'
import type { PickedPerson } from './shareModel'

type Person = PeopleGetOutput['rows'][number]

const props = withDefaults(
  defineProps<{
    nodeKind: string
    disabled?: boolean
    autofocus?: boolean
    allowPublicLinks?: boolean
    share: (people: PickedPerson[], role: number, notify: boolean) => Promise<PickedPerson[]>
  }>(),
  { allowPublicLinks: true },
)
const picked = defineModel<number>('picked', { default: 0 })

const combobox = useTemplateRef<{ focus: (options?: FocusOptions) => void }>('combobox')
const chips = useTemplateRef<HTMLElement>('chips')
const query = ref('')
const rows = ref<Person[]>([])
const loading = ref(false)
const role = ref<number>(DRIVE_ROLES.read)
const notify = ref(true)
const staged = ref<PickedPerson[]>([])
// Suite Guests picked from the directory; a Guest can be given Edit at most.
const guests = new Set<string>()
let request = 0
watch(
  () => staged.value.length,
  (count) => (picked.value = count),
)
onUnmounted(() => {
  request += 1
  picked.value = 0
})

const inviting = computed(() => staged.value.some((person) => person.kind === 'email'))
const addingGuest = computed(() => staged.value.some((person) => guests.has(person.principal)))
const roleChoices = computed(() => [
  roleMenu(
    inviting.value ? 'link' : addingGuest.value ? 'guest' : 'user',
    props.nodeKind,
    role.value,
    (next) => (role.value = next),
  ),
])
watch(addingGuest, (capped) => {
  if (capped && role.value > DRIVE_ROLES.edit) role.value = DRIVE_ROLES.edit
})

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const invitesByEmail = computed(() => props.nodeKind !== 'root' && props.allowPublicLinks)
const fieldLabel = computed(() =>
  invitesByEmail.value ? __('Add people, groups or emails') : __('Add people or groups'),
)

const options = computed(() => [
  ...rows.value
    .filter(
      (person) =>
        !staged.value.some(
          (entry) =>
            entry.principal ===
            (person.kind === 'user' ? person.name : groupPrincipal(person.name)),
        ),
    )
    .map((person) => ({
      type: 'custom' as const,
      key: `${person.kind}:${person.name}`,
      slot: 'person',
      label: person.kind === 'user' ? person.full_name || person.email : person.name,
      kind: person.kind,
      image: person.kind === 'user' ? person.user_image : null,
      isGuest: person.kind === 'user' && person.is_guest,
      description:
        person.kind === 'user'
          ? person.email
          : person.member_count === 1
            ? __('1 member')
            : __('{0} members', [person.member_count]),
      onClick: () => pick(`${person.kind}:${person.name}`),
    })),
  {
    type: 'custom' as const,
    key: 'invite',
    slot: 'person',
    kind: 'email',
    label: query.value.trim(),
    disabled: role.value > DRIVE_ROLES.edit,
    description:
      role.value > DRIVE_ROLES.edit
        ? __('A link gives at most Edit')
        : __('Gets a link by email when you share'),
    condition: ({ query: typed }: { query: string }) =>
      invitesByEmail.value &&
      EMAIL.test(typed.trim()) &&
      !rows.value.some((person) => person.kind === 'user' && person.email === typed.trim()),
    onClick: ({ query: typed }: { query: string }) => {
      const email = typed.trim()
      if (!staged.value.some((person) => person.principal === email))
        staged.value = [
          ...staged.value,
          { principal: email, kind: 'email', label: email, name: null },
        ]
      void nextTick(() => {
        query.value = ''
        combobox.value?.focus()
      })
    },
  },
])

onMounted(() => {
  if (props.autofocus) combobox.value?.focus()
})

async function search(text: string, id: number) {
  if (id !== request) return
  loading.value = true
  try {
    const page = await client.query(api.suite.people.list, text ? { q: text } : {})
    if (id === request) rows.value = page.rows
  } catch {
    if (id === request) rows.value = []
  } finally {
    if (id === request) loading.value = false
  }
}

const searchLater = useDebounceFn((text: string, id: number) => void search(text, id), 250)
watch(
  () => query.value.trim(),
  (text) => {
    loading.value = true
    void searchLater(text, ++request)
  },
  { flush: 'sync' },
)

function onOpen(open: boolean) {
  if (open && !rows.value.length && !loading.value) void search(query.value.trim(), ++request)
}

function pick(value: string | number | null | undefined) {
  if (typeof value !== 'string') return
  const [kind, ...rest] = value.split(':')
  const id = rest.join(':')
  const person = rows.value.find((row) => row.kind === kind && row.name === id)
  const picked: PickedPerson =
    kind === 'user'
      ? {
          principal: id,
          kind: 'user',
          label: person?.kind === 'user' ? person.full_name || person.email : id,
          name: person?.kind === 'user' ? person.full_name : null,
        }
      : { principal: groupPrincipal(id), kind: 'group', label: id, name: null }
  if (person?.kind === 'user' && person.is_guest) guests.add(picked.principal)
  if (!staged.value.some((entry) => entry.principal === picked.principal)) {
    staged.value = [...staged.value, picked]
  }
  void nextTick(() => {
    query.value = ''
    combobox.value?.focus()
  })
}

function unstage(principal: string) {
  staged.value = staged.value.filter((person) => person.principal !== principal)
  void nextTick(() => combobox.value?.focus())
}

function focusLastChip(event: KeyboardEvent) {
  if (query.value || event.key !== 'Backspace') return
  const last = chips.value?.querySelector<HTMLButtonElement>('li:last-child button')
  if (!last) return
  event.preventDefault()
  last.focus()
}

function cancel() {
  staged.value = []
  void nextTick(() => combobox.value?.focus())
}

watch(invitesByEmail, (allowed) => {
  if (!allowed) staged.value = staged.value.filter((person) => person.kind !== 'email')
})

async function submit() {
  const toShare = invitesByEmail.value
    ? staged.value
    : staged.value.filter((person) => person.kind !== 'email')
  if (!toShare.length) {
    staged.value = []
    return
  }
  const remaining = await props.share(toShare, role.value, notify.value)
  staged.value = invitesByEmail.value
    ? remaining
    : remaining.filter((person) => person.kind !== 'email')
  combobox.value?.focus()
}
</script>
