<template>
  <div ref="root" class="flex flex-col gap-2">
    <FormControl
      v-model="emails"
      type="textarea"
      variant="outline"
      :autofocus="autofocus"
      :rows="3"
      class="resize-none"
      :placeholder="__('name@company.com, another@company.com')"
      :description="description"
      :disabled="invite.isPending"
      @keydown.enter="submitOnEnter"
    />
    <template v-if="allowGuest">
      <div class="mt-2 flex items-center justify-between gap-3">
        <span :id="kindLabelId" class="text-sm text-ink-gray-6">{{ __('Invite as') }}</span>
        <TabButtons v-model="kind" :options="KINDS" :aria-labelledby="kindLabelId" />
      </div>
      <template v-if="kind === 'guest'">
        <p class="text-p-sm text-ink-gray-5">
          {{
            __(
              'Guests join with their own email. They see only what is shared with them and cannot use Mail or Calendar.',
            )
          }}
        </p>
        <Switch
          v-model="withDrive"
          :label="__('My files')"
          :description="__('Give them their own storage')"
          :disabled="invite.isPending"
        />
        <FormControl
          v-if="withDrive"
          v-model="driveGb"
          type="number"
          :label="__('Storage limit (GB)')"
          min="0"
          required
          :disabled="invite.isPending"
        />
        <ErrorMessage v-if="withDrive" :message="limitError" />
      </template>
    </template>
    <ErrorMessage :message="displayError" />
  </div>
</template>

<script setup lang="ts">
import { ErrorMessage, FormControl, Switch, TabButtons } from 'frappe-ui'
import { computed, nextTick, onMounted, ref, useId } from 'vue'

import { api, useMutation } from '@/api'
import { TransportError } from '@/platform/transport'

const props = defineProps<{
  prefill?: string
  autofocus?: boolean
  description?: string
  allowGuest?: boolean
}>()
const emit = defineEmits<{ sent: [summary: string] }>()

const root = ref<HTMLElement>()
const emails = ref(props.prefill || '')

onMounted(async () => {
  if (!props.autofocus) return
  await nextTick()
  requestAnimationFrame(() => {
    const textarea = root.value?.querySelector('textarea')
    if (!textarea) return
    textarea.focus()
    textarea.setSelectionRange(textarea.value.length, textarea.value.length)
  })
})

const clientError = ref('')

const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)

const splitEmails = (s: string) =>
  s
    .split(/[\n,]+/)
    .map((e) => e.trim())
    .filter(Boolean)

const KINDS = [
  { value: 'member', label: __('Member') },
  { value: 'guest', label: __('Guest') },
]
const kindLabelId = useId()
const kind = ref<'member' | 'guest'>('member')
const withDrive = ref(false)
const driveGb = ref('')
const GB = 1024 ** 3
const driveBytes = computed(() => {
  if (kind.value !== 'guest' || !withDrive.value) return null
  const gb = Number(driveGb.value)
  return driveGb.value !== '' && gb > 0 ? Math.round(gb * GB) : undefined
})

const limitError = computed(() =>
  driveGb.value !== '' && driveBytes.value === undefined ? __('Enter a storage limit above 0') : '',
)

const canSubmit = computed(
  () => splitEmails(emails.value).some(isEmail) && driveBytes.value !== undefined,
)

const invite = useMutation(api.suite.invitations.create, { silent: true })
const displayError = computed(() => {
  if (clientError.value) return clientError.value
  const error = invite.error
  if (error instanceof TransportError && error.type === 'OutgoingEmailError')
    return __('Outgoing email is not set up. Ask your system administrator to set it up.')
  return error?.message ?? ''
})

async function submit() {
  if (!canSubmit.value || invite.isPending) return
  clientError.value = ''
  const cleaned = splitEmails(emails.value)
  const invalid = cleaned.filter((e) => !isEmail(e))
  if (invalid.length) {
    clientError.value =
      invalid.length === 1
        ? __('"{0}" doesn\'t look like a valid email address.', [invalid[0]])
        : __("These don't look like valid email addresses: {0}", [invalid.join(', ')])
    return
  }
  await invite.run(
    kind.value === 'guest'
      ? { emails: cleaned.join(', '), guest: true, drive_bytes: driveBytes.value }
      : { emails: cleaned.join(', ') },
  )
  const count = new Set(cleaned).size
  const summary = count === 1 ? __("We'll send 1 invite") : __("We'll send {0} invites", [count])
  emails.value = ''
  emit('sent', summary)
}

function submitOnEnter(e: KeyboardEvent) {
  if (!e.metaKey && !e.ctrlKey) return
  e.preventDefault()
  return submit()
}

defineExpose({
  submit,
  canSubmit,
  loading: computed(() => invite.isPending),
})
</script>
