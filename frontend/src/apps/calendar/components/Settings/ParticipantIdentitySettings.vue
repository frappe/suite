<template>
  <!-- A tab of its own: the list, and its one action, New, in the page's header (the bar on a
       phone), as every list tab has it. While an address is open on a computer, the page is
       that address, and New waits for the list. -->
  <SettingsPage
    :title="__('Invite addresses')"
    :description="__('The addresses you organize and attend events as.')"
  >
    <template v-if="isMobile || (!draft && !newAddress)" #actions>
      <Button
        icon-left="lucide-plus"
        :label="isMobile ? __('New') : __('New address')"
        :aria-label="__('New address')"
        :variant="isMobile ? 'ghost' : 'subtle'"
        :size="isMobile ? 'md' : 'sm'"
        @click="addAddress"
      />
    </template>
    <!-- One address, saved or new, edited in place of the list on a computer, where the arrow goes
         back to it; on a phone, in a sheet over the list, as Mail's send-as addresses are. -->
    <component
      :is="isMobile ? AdaptiveDialog : 'div'"
      v-if="draft"
      v-bind="isMobile ? draftSheet : {}"
    >
      <div class="flex flex-col gap-4">
        <SettingsDialogBack
          v-if="!isMobile"
          :title="draft.identity.email"
          :label="__('Back to addresses')"
          @back="showList"
        />
        <FormControl v-model="draft.name" :label="__('Display name')" variant="outline" />
        <FormControl
          v-model="draft.email"
          :label="__('Email address')"
          type="email"
          variant="outline"
        />
        <ErrorMessage :message="saveError" />
        <div v-if="!isMobile" class="flex items-center justify-end gap-2">
          <!-- At the row's other end from Save, so neither is pressed for the other -->
          <Button
            v-if="!draft.identity.default"
            :label="__('Delete')"
            theme="red"
            class="me-auto"
            @click="askToDelete(draft.identity)"
          />
          <Button
            :label="__('Save')"
            variant="solid"
            :disabled="isSaveBlocked"
            :loading="updateIdentity.isPending"
            @click="save"
          />
        </div>
      </div>
    </component>
    <component
      :is="isMobile ? AdaptiveDialog : 'div'"
      v-else-if="newAddress"
      v-bind="isMobile ? newSheet : {}"
    >
      <div class="flex flex-col gap-4">
        <SettingsDialogBack
          v-if="!isMobile"
          :title="__('New address')"
          :label="__('Back to addresses')"
          @back="showList"
        />
        <FormControl
          v-model="newAddress.email"
          :label="__('Email address')"
          placeholder="johndoe@example.com"
          type="email"
          variant="outline"
          :required="true"
          :error="emailError"
        />
        <FormControl
          v-model="newAddress.name"
          :label="__('Display name')"
          placeholder="John Doe"
          variant="outline"
        />
        <div v-if="!isMobile" class="flex items-center justify-end gap-2">
          <Button
            :label="__('Save')"
            variant="solid"
            :disabled="isCreateBlocked"
            :loading="addIdentity.isPending"
            @click="createAddress"
          />
        </div>
      </div>
    </component>
    <!-- On a phone the list stays under an address's sheet -->
    <div v-if="isMobile || (!draft && !newAddress)" class="flex flex-col gap-3">
      <div v-if="participantIdentities.data?.length">
        <SettingsListRow
          v-for="identity in participantIdentities.data"
          :key="identity.name"
          :title="identity.email"
          :options="addressOptions(identity)"
          :menu-label="__('More for {0}', [identity.email])"
          @open="editAddress(identity)"
        >
          <!-- On a phone the address goes under the name, as a contact's does, so neither is cut
               short -->
          <span
            class="flex min-w-0 flex-1 items-baseline gap-2 py-2 text-base max-sm:flex-col max-sm:items-start max-sm:gap-0.5 max-sm:py-2.5"
          >
            <span class="flex min-w-0 max-w-full items-center gap-2">
              <span class="text-ink-gray-8 truncate">{{ titleOf(identity) }}</span>
              <Badge v-if="identity.default" :label="__('Default')" size="sm" class="sm:hidden" />
            </span>
            <span v-if="identity._name" class="text-ink-gray-5 max-w-full truncate">
              {{ identity.email }}
            </span>
            <Badge
              v-if="identity.default"
              :label="__('Default')"
              size="sm"
              class="self-center max-sm:hidden"
            />
          </span>
        </SettingsListRow>
      </div>
      <SettingsEmptyList
        v-else-if="isListRead"
        :title="__('No invite addresses yet')"
        :description="
          __(
            'Invite addresses are the addresses you organize and attend calendar events as. Create one to get started.',
          )
        "
      />
    </div>
    <!-- Outside the pages above: the list and an open address both ask it -->
    <AdaptiveDialog
      v-model:open="showDeleteDialog"
      v-bind="{
        title: __('Delete this invite address?'),
        message: __('This cannot be undone.'),
        actions: [
          {
            label: __('Delete invite address'),
            variant: 'solid' as const,
            theme: 'red' as const,
            loading: deleteIdentity.isPending,
            onClick: () => removeIdentity(),
          },
        ],
      }"
    />
  </SettingsPage>
</template>

<script setup lang="ts">
import { Badge, Button, ErrorMessage, FormControl } from 'frappe-ui'
import { Edit2, Pin, Trash2 } from 'lucide-vue-next'
import { computed, ref } from 'vue'

import { api, useMutation, type OutputOf } from '@/api'
import { userStore } from '@/apps/calendar/stores/user'
import { isEmail, raiseToast } from '@/apps/calendar/utils'
import { failureLine } from '@/platform/feedback'
import AdaptiveDialog from '@/platform/feedback/AdaptiveDialog.vue'
import { useScreenSize } from '@/platform/phone-width'
import SettingsDialogBack from '@/platform/settings/SettingsDialogBack.vue'
import SettingsEmptyList from '@/platform/settings/SettingsEmptyList.vue'
import SettingsListRow from '@/platform/settings/SettingsListRow.vue'
import SettingsPage from '@/platform/settings/SettingsPage.vue'
import { translate as __ } from '@/platform/translation'

const store = userStore()
const { participantIdentities } = store
const { isMobile } = useScreenSize()

type InviteAddress = OutputOf<typeof api.mail.participantIdentities.list>[number]

/** The address that is open, and what its form holds. */
interface Draft {
  identity: InviteAddress
  name: string
  email: string
}

// Unset, the list shows
const draft = ref<Draft>()
// Each clears the other: on a phone the last one's sheet may still be sliding away, and the form
// shown is the draft's while there is one.
function editAddress(identity: InviteAddress) {
  newAddress.value = undefined
  draft.value = { identity, name: identity._name, email: identity.email }
  updateIdentity.reset()
  isSheetOpen.value = true
}

const newAddress = ref<{ email: string; name: string }>()
function addAddress() {
  draft.value = undefined
  newAddress.value = { email: '', name: '' }
  triedEmail.value = undefined
  isSheetOpen.value = true
}

function titleOf(identity: InviteAddress) {
  return identity._name || identity.email
}

const isListRead = computed(() => !participantIdentities.isFetching)
function showList() {
  draft.value = undefined
  newAddress.value = undefined
}

// A phone's sheets: Save under the fields, the width of the sheet. Delete is on the row's menu.
// A sheet slides away before its form goes: the form is cleared once it is out of sight.
const isSheetOpen = ref(false)
function closeForm() {
  if (isMobile.value) isSheetOpen.value = false
  else showList()
}
const sheet = (
  title: string,
  save: { disabled: boolean; loading: boolean; run: () => unknown },
) => ({
  open: isSheetOpen.value,
  title,
  'onUpdate:open': (open: boolean) => !open && closeForm(),
  onAfterLeave: showList,
  actions: [
    {
      label: __('Save'),
      variant: 'solid' as const,
      disabled: save.disabled,
      loading: save.loading,
      onClick: () => save.run(),
    },
  ],
})
const draftSheet = computed(() =>
  sheet(draft.value?.identity.email ?? '', {
    disabled: isSaveBlocked.value,
    loading: updateIdentity.isPending,
    run: save,
  }),
)
const newSheet = computed(() =>
  sheet(__('New address'), {
    disabled: isCreateBlocked.value,
    loading: addIdentity.isPending,
    run: createAddress,
  }),
)

// Nothing to save until the form differs from the address as it was read
const isSaveBlocked = computed(() => {
  const form = draft.value
  if (!form) {
    return true
  }

  return form.name === form.identity._name && form.email === form.identity.email
})

// A refused save is said on the page that was saved, where the eyes are, so no toast says it too
const updateIdentity = useMutation(api.mail.participantIdentities.update, { silent: true })
const saveError = computed(() => failureLine(updateIdentity.error))
async function save() {
  const form = draft.value
  if (!form) {
    return
  }

  const { account, id } = form.identity
  await updateIdentity.run({ account, id, name: form.name, email: form.email })
  raiseToast(__('Invite address updated'))
  // A slow save can end after another page was opened, and that page stays
  if (draft.value === form) {
    closeForm()
  }
}

const addIdentity = useMutation(api.mail.participantIdentities.create, { silent: true })
const isCreateBlocked = computed(() => !newAddress.value?.email)
// The email Save was last pressed on. What is wrong with it is said under its field until it is
// changed: that it is no email address, or the reason the server refused it
const triedEmail = ref<string>()
const emailError = computed(() => {
  const email = newAddress.value?.email
  if (email === undefined || email !== triedEmail.value) {
    return undefined
  }

  if (!isEmail(email)) {
    return __('Enter a valid email address')
  }

  return failureLine(addIdentity.error)
})
async function createAddress() {
  const form = newAddress.value
  if (!form) {
    return
  }

  triedEmail.value = form.email
  if (!isEmail(form.email)) {
    return
  }

  await addIdentity.run({ account: store.accountId, ...form })
  raiseToast(__('Invite address created'))
  if (newAddress.value === form) {
    closeForm()
  }
}

// Asked from the list, which has no line of its own for a refusal, so a toast says it
const makeDefault = useMutation(api.mail.participantIdentities.update)
function setAsDefault(identity: InviteAddress) {
  const { account, id, _name: name, email } = identity

  return makeDefault.run({ account, id, name, email, default: true })
}

// The address the question "Delete this invite address?" is about
const deleting = ref<InviteAddress>()
const showDeleteDialog = ref(false)
function askToDelete(identity: InviteAddress) {
  deleting.value = identity
  showDeleteDialog.value = true
}

const deleteIdentity = useMutation(api.mail.participantIdentities.delete)
async function removeIdentity() {
  if (!deleting.value) {
    return
  }

  await deleteIdentity.run({ names: [deleting.value.name] })
  raiseToast(__('Invite address deleted'))
  showDeleteDialog.value = false
  // Deleted from its own page, the address has no page left to show
  closeForm()
}

function addressOptions(identity: InviteAddress) {
  return [
    {
      label: __('Edit'),
      icon: Edit2,
      onClick: () => editAddress(identity),
    },
    {
      label: __('Set as default'),
      icon: Pin,
      condition: () => !identity.default,
      onClick: () => setAsDefault(identity),
    },
    {
      label: __('Delete'),
      icon: Trash2,
      theme: 'red' as const,
      // New events are organized as the default, and with none left they could not be made. Another
      // is made the default first, as a calendar is.
      condition: () => !identity.default,
      onClick: () => askToDelete(identity),
    },
  ]
}
</script>
