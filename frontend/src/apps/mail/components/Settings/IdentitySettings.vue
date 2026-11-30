<template>
  <component
    :is="isMobile ? AdaptiveDialog : 'div'"
    v-if="draft"
    v-bind="isMobile ? draftSheet : {}"
  >
    <div class="flex flex-col gap-4">
      <SettingsDialogBack
        v-if="!isMobile"
        :title="formTitle"
        :label="__('Back to addresses')"
        @back="showList"
      />
      <FormControl
        v-if="!draft.identity"
        v-model="draft.email"
        :label="__('Email address')"
        placeholder="johndoe@example.com"
        type="email"
        variant="outline"
        :required="true"
        :error="emailError"
      />
      <FormControl
        v-model="draft.name"
        :label="__('Display name')"
        :placeholder="draft.identity ? undefined : 'John Doe'"
        variant="outline"
      />

      <FormControl
        type="select"
        :model-value="signatureChoice"
        :label="__('Signature')"
        :options="signatureChoices"
        variant="outline"
        @update:model-value="chooseSignature"
      />
      <MailRichTextField
        v-if="isWritingSignature"
        v-model="draft.signature"
        :placeholder="__('Write your signature here')"
      />
      <NamedAddressList
        v-if="shows.replyTo"
        v-model="draft.replyTo"
        :autofocus="revealed === 'replyTo'"
        :label="__('Reply-to')"
        :description="__('Replies to your mail go to these addresses.')"
        :is-checked="isChecked"
      />
      <NamedAddressList
        v-if="shows.bcc"
        v-model="draft.bcc"
        :autofocus="revealed === 'bcc'"
        :label="__('Bcc')"
        :description="__('These addresses get a hidden copy of each message you send.')"
        :is-checked="isChecked"
      />
      <div v-if="!shows.replyTo || !shows.bcc" class="flex gap-2">
        <Button
          v-if="!shows.replyTo"
          icon-left="lucide-plus"
          :label="__('Add reply-to')"
          :size="buttonSize"
          @click="revealList('replyTo')"
        />
        <Button
          v-if="!shows.bcc"
          icon-left="lucide-plus"
          :label="__('Add Bcc')"
          :size="buttonSize"
          @click="revealList('bcc')"
        />
      </div>
      <ErrorMessage :message="saveError" />
      <SettingsDialogActions v-if="!isMobile">
        <Button
          :label="__('Save')"
          variant="solid"
          :size="buttonSize"
          :disabled="isSaveBlocked"
          :loading="isSaving"
          @click="save"
        />
      </SettingsDialogActions>
    </div>
  </component>
  <div v-if="isMobile || !draft" class="flex flex-col gap-3">
    <SettingsDialogActions bar>
      <Button
        icon-left="lucide-plus"
        :label="__('New')"
        :aria-label="__('New address')"
        :variant="isMobile ? 'ghost' : 'subtle'"
        :size="buttonSize"
        @click="addAddress"
      />
    </SettingsDialogActions>
    <div v-if="identities.data?.length">
      <div
        v-for="identity in identities.data"
        :key="identity.name"
        class="hover:bg-surface-gray-1 -mx-2 flex items-center rounded-4 px-3 max-sm:-mx-4 max-sm:px-4"
      >
        <button
          type="button"
          class="flex min-w-0 flex-1 flex-col items-start gap-0.5 py-2.5 text-left text-base"
          @click="editAddress(identity)"
        >
          <span class="flex min-w-0 max-w-full items-center gap-2">
            <span class="text-ink-gray-8 truncate">{{ titleOf(identity) }}</span>
            <Badge v-if="isDefault(identity)" :label="__('Default')" size="sm" />
          </span>
          <span v-if="identity._name" class="text-ink-gray-5 max-w-full truncate">
            {{ identity.email }}
          </span>
        </button>
        <AdaptiveDropdown :options="addressOptions(identity)" :title="identity.email">
          <Button variant="ghost" :aria-label="__('More for {0}', [identity.email])">
            <template #icon>
              <Ellipsis class="text-ink-gray-5 h-4 w-4" />
            </template>
          </Button>
        </AdaptiveDropdown>
      </div>
    </div>
    <SettingsEmptyList
      v-else-if="isListRead"
      :title="__('No send-as addresses yet')"
      :description="
        __('Send-as addresses are the addresses you send mail as. Create one to get started.')
      "
    />
  </div>
  <AdaptiveDialog
    v-model:open="showDeleteDialog"
    v-bind="{
      title: __('Delete this address?'),
      message: __('This cannot be undone.'),
      actions: [
        {
          label: __('Delete address'),
          variant: 'solid' as const,
          theme: 'red' as const,
          loading: deleteIdentity.isPending,
          onClick: () => deleteIdentitySubmit(),
        },
      ],
    }"
  />
</template>

<script setup lang="ts">
import { Badge, Button, ErrorMessage, FormControl } from 'frappe-ui'
import { Edit2, Ellipsis, Pin, Trash2 } from 'lucide-vue-next'
import { computed, reactive, ref } from 'vue'

import { api, useMutation, useQuery } from '@/api'
import MailRichTextField from '@/apps/mail/components/Controls/MailRichTextField.vue'
import NamedAddressList from '@/apps/mail/components/Controls/NamedAddressList.vue'
import { useAccountPreferences } from '@/apps/mail/composables/useAccountPreferences'
import { userStore } from '@/apps/mail/stores/user'
import type { Identity } from '@/apps/mail/types'
import { isEmail, raiseToast } from '@/apps/mail/utils'
import { useScreenSize } from '@/apps/mail/utils/composables'
import { failureLine } from '@/platform/feedback'
import AdaptiveDialog from '@/platform/feedback/AdaptiveDialog.vue'
import AdaptiveDropdown from '@/platform/feedback/AdaptiveDropdown.vue'
import SettingsDialogActions from '@/platform/settings/SettingsDialogActions.vue'
import SettingsDialogBack from '@/platform/settings/SettingsDialogBack.vue'
import SettingsEmptyList from '@/platform/settings/SettingsEmptyList.vue'
import { translate as __ } from '@/platform/translation'

const store = userStore()
const { identities } = store
const { isMobile } = useScreenSize()
const buttonSize = computed(() => (isMobile.value ? 'md' : 'sm'))
const signatures = useQuery(api.mail.signatures.list)

interface Address {
  email: string
  display_name: string
}

function rowsOf(addresses?: Identity['reply_to']) {
  return (addresses ?? []).map(({ email, display_name }) => ({
    email,
    display_name: display_name ?? '',
  }))
}

interface Draft {
  identity?: Identity
  email: string
  name: string
  replyTo: Address[]
  bcc: Address[]
  signature: string
  picked?: string
}

function draftOf(identity: Identity): Draft {
  return {
    identity,
    email: identity.email,
    name: identity._name ?? '',
    replyTo: rowsOf(identity.reply_to),
    bcc: rowsOf(identity.bcc),
    signature: identity.html_signature ?? '',
  }
}

const draft = ref<Draft>()
const shows = reactive({ replyTo: false, bcc: false })
const revealed = ref<'replyTo' | 'bcc'>()
function revealList(list: 'replyTo' | 'bcc') {
  const form = draft.value
  if (!form) {
    return
  }

  form[list].push({ email: '', display_name: '' })
  shows[list] = true
  revealed.value = list
}

function filled(addresses: Address[]) {
  return addresses.flatMap((address) => {
    const row = { email: address.email.trim(), display_name: address.display_name.trim() }
    if (!row.email && !row.display_name) {
      return []
    }

    return [row]
  })
}

function changesOf(form: Draft) {
  return {
    name: form.name,
    reply_to: filled(form.replyTo),
    bcc: filled(form.bcc),
    html_signature: form.signature,
    signature: savedSignatureOf(form)?.name ?? null,
  }
}

const isChecked = ref(false)
function editAddress(identity: Identity) {
  draft.value = draftOf(identity)
  isSheetOpen.value = true
  isChecked.value = false
  revealed.value = undefined
  shows.replyTo = draft.value.replyTo.length > 0
  shows.bcc = draft.value.bcc.length > 0
  saveIdentity.reset()
}

function addAddress() {
  draft.value = { email: '', name: '', replyTo: [], bcc: [], signature: '' }
  isSheetOpen.value = true
  isChecked.value = false
  revealed.value = undefined
  shows.replyTo = false
  shows.bcc = false
  triedEmail.value = undefined
  addIdentity.reset()
}
const formTitle = computed(() => draft.value?.identity?.email ?? __('New address'))

function titleOf(identity: Identity) {
  return identity._name || identity.email
}

const isListRead = computed(() => !identities.isFetching)
function showList() {
  draft.value = undefined
}

const isSheetOpen = ref(false)
function closeForm() {
  if (isMobile.value) {
    isSheetOpen.value = false
  } else {
    showList()
  }
}
const draftSheet = computed(() => ({
  open: isSheetOpen.value,
  title: formTitle.value,
  'onUpdate:open': (open: boolean) => !open && closeForm(),
  onAfterLeave: showList,
  actions: [
    {
      label: __('Save'),
      variant: 'solid' as const,
      disabled: isSaveBlocked.value,
      loading: isSaving.value,
      onClick: () => save(),
    },
  ],
}))

const isSaveBlocked = computed(() => {
  const form = draft.value
  if (!form) {
    return true
  }

  if (!form.identity) {
    return !form.email.trim()
  }

  if (identities.isFetching) {
    return true
  }

  return JSON.stringify(changesOf(form)) === JSON.stringify(changesOf(draftOf(form.identity)))
})
const isSaving = computed(() => saveIdentity.isPending || addIdentity.isPending)

const saveIdentity = useMutation(api.mail.identities.save, { silent: true })
const saveError = computed(() => failureLine(saveIdentity.error))
async function save() {
  const form = draft.value
  if (!form) {
    return
  }

  const changes = changesOf(form)
  isChecked.value = true
  const email = form.email.trim()
  if (!form.identity) {
    triedEmail.value = form.email
  }
  const addresses = [...changes.reply_to, ...changes.bcc]
  if (!addresses.every((address) => isEmail(address.email)) || !isEmail(email)) {
    return
  }

  if (form.identity) {
    await saveIdentity.run({ account: form.identity.account, id: form.identity.id, ...changes })
    raiseToast(__('Address updated'))
  } else {
    const { signature: _linked, ...content } = changes
    await addIdentity.run({ account: store.accountId, email, ...content })
    raiseToast(__('Address created'))
  }
  if (draft.value === form) {
    closeForm()
  }
}

const NONE = 'none'
const CUSTOM = 'custom'
const SAVED = 'saved:'
const savedSignatures = computed(() =>
  (signatures.data ?? []).filter((signature) => signature.html_body),
)
const signatureChoices = computed(() => [
  { label: __('None'), value: NONE },
  ...savedSignatures.value.map((signature) => ({
    label: signature.signature_name,
    value: SAVED + signature.name,
  })),
  { label: __('Custom'), value: CUSTOM },
])
function savedSignatureOf(form: Draft) {
  if (form.picked === CUSTOM || !form.signature) {
    return undefined
  }

  const matching = savedSignatures.value.filter(({ html_body }) => html_body === form.signature)
  return (
    matching.find(({ name }) => SAVED + name === form.picked) ??
    matching.find(
      (signature) => !!form.identity && signature.identities.includes(form.identity.name),
    ) ??
    matching[0]
  )
}
const signatureChoice = computed(() => {
  const form = draft.value
  const saved = form && savedSignatureOf(form)
  if (saved) {
    return SAVED + saved.name
  }

  return form?.picked === CUSTOM || form?.signature ? CUSTOM : NONE
})
const isWritingSignature = computed(() => signatureChoice.value === CUSTOM)
function chooseSignature(choice: unknown) {
  if (!draft.value) {
    return
  }

  draft.value.picked = String(choice)
  if (choice === CUSTOM) {
    return
  }

  const saved = savedSignatures.value.find((signature) => SAVED + signature.name === choice)
  draft.value.signature = saved?.html_body ?? ''
}

const addIdentity = useMutation(api.mail.identities.create, { silent: true })
const triedEmail = ref<string>()
const emailError = computed(() => {
  const email = draft.value?.identity ? undefined : draft.value?.email
  if (email === undefined || email !== triedEmail.value) {
    return undefined
  }

  if (!isEmail(email)) {
    return __('Enter a valid email address')
  }

  return failureLine(addIdentity.error)
})
const { preferences, change } = useAccountPreferences()
const defaultEmail = computed(() => {
  if (!preferences.value) {
    return undefined
  }

  const saved = preferences.value.default_outgoing_email?.toLowerCase()
  const emails = (identities.data ?? []).map((identity) => identity.email)

  return emails.find((address) => address.toLowerCase() === saved) ?? emails[0]
})
function isDefault(identity: Identity) {
  return identity.email === defaultEmail.value
}

const deleting = ref<Identity>()
const showDeleteDialog = ref(false)
function askToDelete(identity: Identity) {
  deleting.value = identity
  showDeleteDialog.value = true
}

const deleteIdentity = useMutation(api.mail.identities.delete)
async function deleteIdentitySubmit() {
  if (!deleting.value) {
    return
  }

  await deleteIdentity.run({ names: [deleting.value.name] })
  raiseToast(__('Address deleted'))
  showDeleteDialog.value = false
}

function addressOptions(identity: Identity) {
  return [
    {
      label: __('Set as default'),
      icon: Pin,
      condition: () => !!defaultEmail.value && !isDefault(identity),
      onClick: () => change({ default_outgoing_email: identity.email }),
    },
    {
      label: __('Edit'),
      icon: Edit2,
      onClick: () => editAddress(identity),
    },
    {
      label: __('Delete'),
      icon: Trash2,
      theme: 'red' as const,
      condition: () => !!identity.may_delete,
      onClick: () => askToDelete(identity),
    },
  ]
}
</script>
