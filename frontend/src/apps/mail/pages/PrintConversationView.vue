<template>
  <main class="mx-auto max-w-3xl p-8 print:max-w-none print:p-0">
    <h1 class="text-ink-gray-9 mb-1 text-xl font-semibold">{{ subject || __('[No subject]') }}</h1>
    <p v-if="label" class="text-ink-gray-5 mb-4 text-sm">{{ label }}</p>
    <p v-if="status" class="text-ink-gray-6 text-sm print:hidden" role="status">{{ status }}</p>
    <div
      v-if="failed"
      class="text-ink-gray-6 flex items-center gap-2 text-sm print:hidden"
      role="alert"
    >
      {{ __('The conversation couldn’t be loaded to print.') }}
      <Button variant="ghost" size="sm" @click="load">{{ __('Try again') }}</Button>
    </div>

    <AdaptiveDialog v-model:open="choosing" :title="__('Print which messages?')">
      <div class="space-y-3 text-base">
        <p class="text-ink-gray-6">
          {{
            __('This conversation has {0} messages. A printout holds up to {1}.', [
              count.toLocaleString('en'),
              String(PRINT_LIMIT),
            ])
          }}
        </p>
        <label class="flex items-center gap-2">
          <input v-model="kind" type="radio" value="newest" />
          {{ __('The newest {0}', [String(PRINT_LIMIT)]) }}
        </label>
        <label class="flex items-center gap-2">
          <input v-model="kind" type="radio" value="oldest" />
          {{ __('The oldest {0}', [String(PRINT_LIMIT)]) }}
        </label>
        <label class="flex items-center gap-2">
          <input v-model="kind" type="radio" value="dates" />
          {{ __('Messages between two dates') }}
        </label>
        <div v-if="kind === 'dates'" class="flex gap-2 pl-6">
          <FormControl v-model="from" type="date" :label="__('From')" />
          <FormControl v-model="to" type="date" :label="__('To')" />
        </div>
        <p v-if="kind === 'dates' && !chosenRange" class="text-ink-red-4 text-sm">
          {{ __('Choose dates that hold 1 to {0} messages.', [String(PRINT_LIMIT)]) }}
        </p>
        <div class="flex justify-end pt-2">
          <Button variant="solid" :disabled="!chosenRange" @click="chooseAndPrint">
            {{ __('Print') }}
          </Button>
        </div>
      </div>
    </AdaptiveDialog>

    <article
      v-for="mail in printed"
      :key="mail.name"
      class="border-outline-gray-1 break-inside-avoid-page border-t py-4"
    >
      <header class="mb-3 text-sm">
        <div class="text-ink-gray-9 font-semibold">{{ mail.from_name || mail.from_email }}</div>
        <div v-for="line in recipientLines(mail)" :key="line.label" class="text-ink-gray-6">
          {{ line.label }}: {{ line.names }}
        </div>
        <div class="text-ink-gray-6">
          {{ inUserTimeZone(mail.received_at).format('ddd, D MMM YYYY [at] h:mm A') }}
        </div>
      </header>
      <PrintedBody
        :html="mail.html_body || plainTextToHtml(mail.text_body)"
        :block-remote="blocksImagesFrom(mail.from_email)"
        @settled="settled.add(mail.name)"
      />
      <p v-if="attachmentNames(mail)" class="text-ink-gray-6 mt-2 text-sm">
        {{ __('Attachments') }}: {{ attachmentNames(mail) }}
      </p>
    </article>
  </main>
</template>

<script setup lang="ts">
import { Button, FormControl } from 'frappe-ui'
import { computed, onMounted, reactive, ref, shallowRef, watch } from 'vue'

import { api, client, type OutputOf } from '@/api'
import PrintedBody from '@/apps/mail/components/PrintedBody.vue'
import { userStore } from '@/apps/mail/stores/user'
import type { Mail, Recipient } from '@/apps/mail/types'
import { plainTextToHtml } from '@/apps/mail/utils'
import { useAccountScope } from '@/apps/mail/utils/accountScope'
import { mailOf, readContents, type IndexEntry } from '@/apps/mail/utils/conversationContent'
import { inUserTimeZone } from '@/apps/mail/utils/datetime'
import {
  asksWhichToPrint,
  PRINT_BATCH,
  PRINT_LIMIT,
  printedLabel,
  printedRange,
  type PrintChoice,
} from '@/apps/mail/utils/printSelection'
import { useRemoteImageRule } from '@/apps/mail/utils/remoteImages'
import AdaptiveDialog from '@/platform/feedback/AdaptiveDialog.vue'
import { translate as __ } from '@/platform/translation'

// Print all, in a window of its own (decision D3): the conversation's every message, or past
// PRINT_LIMIT the ones chosen, each read whole a batch at a time and printed once its images are
// in. The window prints itself and stays, for the reader to print again or close.

const { accountId, threadID, view } = defineProps<{
  accountId: string
  threadID: string
  view?: string
}>()

const subject = ref('')
const index = shallowRef<IndexEntry[]>([])
const printed = shallowRef<Mail[]>([])
const status = ref('')
const range = shallowRef<{ start: number; end: number }>()
const settled = reactive(new Set<string>())
const failed = ref(false)
// Remote images print as the reader shows them, by the account's setting and whom it trusts.
const scope = useAccountScope(() => accountId)
const { blocksImagesFrom } = useRemoteImageRule(scope)

// Each kind of recipient on a line of its own, as the reader names them: To, then Cc, then Bcc.
const RECIPIENT_KINDS: { type: Recipient['type']; label: () => string }[] = [
  { type: 'To', label: () => __('To') },
  { type: 'Cc', label: () => __('Cc') },
  { type: 'Bcc', label: () => __('Bcc') },
]
const recipientLines = (mail: Mail) =>
  RECIPIENT_KINDS.flatMap(({ type, label }) => {
    const names = mail.recipients
      .filter((recipient) => recipient.type === type)
      .map((recipient) => recipient.display_name || recipient.email)
    return names.length ? [{ label: label(), names: names.join(', ') }] : []
  })
// The files sent with it, by name: a printout can't hold them, but says what came with it.
const attachmentNames = (mail: Mail) =>
  mail.attachments
    .filter((attachment) => attachment.filename && attachment.disposition === 'attachment')
    .map((attachment) => attachment.filename)
    .join(', ')

const count = computed(() => index.value.length)
const label = computed(() => (range.value ? printedLabel(range.value, count.value) : ''))

const choosing = ref(false)
const kind = ref<'newest' | 'oldest' | 'dates'>('newest')
const from = ref('')
const to = ref('')
const choice = computed<PrintChoice>(() =>
  kind.value === 'dates' ? { kind: 'dates', from: from.value, to: to.value } : { kind: kind.value },
)
const chosenRange = computed(() => printedRange(index.value, choice.value))

const print = async (chosen: { start: number; end: number }) => {
  range.value = chosen
  const entries = index.value.slice(chosen.start, chosen.end)
  for (let start = 0; start < entries.length; start += PRINT_BATCH) {
    status.value = __('Loading {0} of {1} messages', [String(start), String(entries.length)])
    const batch = entries.slice(start, start + PRINT_BATCH).map((entry) => entry.id)
    await readContents(accountId, batch, { full: true })
  }
  status.value = __('Waiting for images')
  printed.value = entries.map((entry) => mailOf(accountId, threadID, entry, new Map()))
}

// A read that fails says so, with a way to ask again, rather than loading on.
const attempt = async (step: () => Promise<void>) => {
  failed.value = false
  try {
    await step()
  } catch {
    status.value = ''
    failed.value = true
  }
}

const chooseAndPrint = () => {
  if (!chosenRange.value) return
  choosing.value = false
  void attempt(() => print(chosenRange.value!))
}

// Printed once every message's body has settled, its images in or waited for.
watch(
  () => printed.value.length > 0 && printed.value.every((mail) => settled.has(mail.name)),
  (ready) => {
    if (!ready) return
    status.value = ''
    document.title = [subject.value, label.value].filter(Boolean).join(' · ')
    window.print()
  },
)

const show = async (opened: OutputOf<typeof api.mail.threads.open>) => {
  subject.value = opened.subject ?? ''
  index.value = opened.index.filter((entry) => !entry.draft)
  if (asksWhichToPrint(index.value.length)) {
    status.value = ''
    choosing.value = true
    return
  }
  const whole = printedRange(index.value, { kind: 'all' })
  if (whole) await print(whole)
}

const load = () =>
  attempt(async () => {
    status.value = __('Loading the conversation')
    const [opened] = await Promise.all([
      client.query(api.mail.threads.open, {
        account: accountId,
        thread_id: threadID,
        view: view ?? null,
      }),
      // Whom the account trusts, before any body is drawn by it.
      scope.identities.value.refetch().catch(() => {}),
      scope.screenedAddresses.value.refetch().catch(() => {}),
      userStore()
        .globalScreenedAddresses.refetch()
        .catch(() => {}),
    ])
    await show(opened)
  })

onMounted(() => void load())
</script>
