<template>
  <main>
    <div v-if="!page || status" class="mx-auto max-w-3xl p-8 print:hidden">
      <template v-if="!page">
        <h1 class="text-ink-gray-9 mb-1 text-xl font-semibold">
          {{ subject || __('[No subject]') }}
        </h1>
        <p v-if="label" class="text-ink-gray-5 mb-4 text-sm">{{ label }}</p>
      </template>
      <p v-if="status" class="text-ink-gray-6 text-sm" role="status">{{ status }}</p>
      <div v-if="failed" class="text-ink-gray-6 flex items-center gap-2 text-sm" role="alert">
        {{ __('The conversation couldn’t be loaded to print.') }}
        <Button variant="ghost" size="sm" @click="load">{{ __('Try again') }}</Button>
      </div>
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

    <iframe
      v-if="page"
      ref="frame"
      class="mx-auto block w-full max-w-3xl print:max-w-none"
      :style="{ height: `${height}px` }"
      :title="subject || __('[No subject]')"
      :sandbox="CONVERSATION_SANDBOX"
      :srcdoc="page"
      @load="drawAndPrint"
    />
  </main>
</template>

<script setup lang="ts">
import { useEventListener, useResizeObserver } from '@vueuse/core'
import { Button, FormControl } from 'frappe-ui'
import { computed, onMounted, ref, shallowRef, useTemplateRef } from 'vue'

import { api, client, type OutputOf } from '@/api'
import { userStore } from '@/apps/mail/stores/user'
import type { Mail, Recipient } from '@/apps/mail/types'
import { isMac, plainTextToHtml } from '@/apps/mail/utils'
import { useAccountScope } from '@/apps/mail/utils/accountScope'
import { mailOf, readContents, type IndexEntry } from '@/apps/mail/utils/conversationContent'
import {
  CONVERSATION_SANDBOX,
  conversationPage,
  drawBodies,
  type PrintedMessage,
} from '@/apps/mail/utils/printMail'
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

const { accountId, threadID, view } = defineProps<{
  accountId: string
  threadID: string
  view?: string
}>()

const subject = ref('')
const index = shallowRef<IndexEntry[]>([])
const page = ref('')
const frame = useTemplateRef<HTMLIFrameElement>('frame')
const drawn = shallowRef<HTMLElement>()
const height = ref(0)
const status = ref('')
const range = shallowRef<{ start: number; end: number }>()
const failed = ref(false)
const scope = useAccountScope(() => accountId)
const { blocksImagesFrom } = useRemoteImageRule(scope)

const namesOf = (mail: Mail, type: Recipient['type']) =>
  mail.recipients
    .filter((recipient) => recipient.type === type)
    .map((recipient) => recipient.display_name || recipient.email)
    .join(', ')
const printed = (mail: Mail): PrintedMessage => ({
  from: mail.from_name || mail.from_email,
  to: namesOf(mail, 'To'),
  cc: namesOf(mail, 'Cc'),
  bcc: namesOf(mail, 'Bcc'),
  receivedAt: mail.received_at,
  body: mail.html_body || plainTextToHtml(mail.text_body),
  blockRemote: blocksImagesFrom(mail.from_email),
  attachments: mail.attachments
    .filter((attachment) => attachment.filename && attachment.disposition === 'attachment')
    .map((attachment) => attachment.filename),
})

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
  page.value = conversationPage(
    subject.value,
    label.value,
    entries.map((entry) => printed(mailOf(accountId, threadID, entry, new Map()))),
  )
}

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

const printFrame = () => frame.value?.contentWindow?.print()
const printOnShortcut = (event: KeyboardEvent) => {
  if (!page.value || event.key?.toLowerCase() !== 'p') return
  if (!(isMac ? event.metaKey : event.ctrlKey) || event.shiftKey || event.altKey) return
  event.preventDefault()
  printFrame()
}
useEventListener(window, 'keydown', printOnShortcut)
useEventListener(() => drawn.value?.ownerDocument, 'keydown', printOnShortcut)
useResizeObserver(drawn, () => {
  height.value = Math.ceil(drawn.value?.getBoundingClientRect().height ?? 0)
})

const drawAndPrint = async () => {
  const doc = frame.value?.contentDocument
  if (!doc) return
  drawn.value = doc.documentElement
  await drawBodies(doc)
  status.value = ''
  document.title = [subject.value, label.value].filter(Boolean).join(' · ')
  printFrame()
}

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
