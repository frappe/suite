<template>
  <div
    ref="composerRoot"
    class="bg-surface-base fixed inset-x-0 z-30 flex flex-col overflow-hidden"
    :style="{ top: `${keyboardTop}px`, height: `${viewportHeight}px` }"
    :inert="isSending || undefined"
  >
    <header
      class="bg-surface-base z-20 flex shrink-0 items-center gap-2 pb-2.5 pl-2 pr-4 pt-[calc(env(safe-area-inset-top)+0.875rem)]"
    >
      <Button
        variant="ghost"
        class="touch-target !h-8 !w-8"
        :label="__('Close')"
        @click="closeCompose"
      >
        <template #icon>
          <span class="lucide-x text-ink-gray-5 size-5" aria-hidden="true" />
        </template>
      </Button>
      <div class="flex min-w-0 flex-1 items-center gap-2">
        <h2
          class="text-ink-gray-8 truncate text-base font-medium"
          :class="{ 'sr-only': saveState.isFailing && saveState.status !== 'gone' }"
        >
          {{ title }}
        </h2>
        <ComposeSaveState :state="saveState" as-title />
      </div>
      <ReminderMenu
        :current="remindAt"
        :removable="!!remindAt"
        @pick="setRemindAt"
        @remove="setRemindAt()"
      >
        <Button
          variant="ghost"
          class="touch-target !h-8 !w-8"
          :class="{ '!bg-surface-gray-3': remindAt }"
          :label="remindLabel"
        >
          <template #icon>
            <span
              :class="remindAt ? 'lucide-bell' : 'lucide-bell-plus'"
              class="text-ink-gray-5 size-5"
              aria-hidden="true"
            />
          </template>
        </Button>
      </ReminderMenu>
      <AdaptiveDropdown :options="ACTIONS">
        <Button variant="ghost" class="touch-target !h-8 !w-8" :label="__('More actions')">
          <template #icon>
            <span class="lucide-ellipsis text-ink-gray-5 size-5" aria-hidden="true" />
          </template>
        </Button>
      </AdaptiveDropdown>
    </header>

    <div class="relative flex min-h-0 w-full flex-1 flex-col" :class="{ 'opacity-50': isSending }">
      <ComposeDraftNotice
        :is-gone="saveState.status === 'gone'"
        @keep-as-new="keepAsNewDraft"
        @discard="discardMail"
      >
        <Editor
          ref="textEditor"
          :model-value="editorContent"
          :extensions="editorExtensions"
          :upload-function="uploadInlineImage"
          @change="onEditorChange"
        >
          <template #default="{ editor }">
            <div
              ref="scroller"
              class="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain"
              @touchstart.passive="startTap"
              @touchend="endTap"
              @scroll.passive="noteScroll"
              @focusin="onFocusIn"
            >
              <div class="flex flex-col divide-y border-b" @click.stop>
                <div v-if="showsFrom" class="flex min-h-13 items-center gap-2 px-4 py-2">
                  <span class="text-ink-gray-5 flex h-7 w-10 shrink-0 items-center text-base">{{
                    __('From')
                  }}</span>
                  <Combobox
                    :model-value="mail.from_email"
                    :options="identityOptions"
                    trigger="button"
                    class="-ml-[9px] min-w-0 !text-ink-gray-8"
                    @update:model-value="mail.from_email = typeof $event === 'string' ? $event : ''"
                  />
                </div>
                <div class="flex flex-col">
                  <div class="flex min-h-13 items-start gap-2 px-4 py-3">
                    <span
                      class="text-ink-gray-5 flex min-h-7 w-10 shrink-0 items-center text-base"
                      >{{ __('To') }}</span
                    >
                    <RecipientInput
                      ref="toInput"
                      v-model="mail.to"
                      field="to"
                      :suggestions-to="toSuggestions"
                      class="min-w-0 flex-1"
                      @move="moveRecipient"
                      @show-cc-bcc="showCcBcc = true"
                    />
                    <Button
                      variant="ghost"
                      class="touch-target"
                      :label="__('Cc and Bcc')"
                      @click="showCcBcc = !showCcBcc"
                    >
                      <template #icon>
                        <span
                          :class="showCcBcc ? 'lucide-chevron-up' : 'lucide-chevron-down'"
                          class="text-ink-gray-5 h-4 w-4"
                          aria-hidden="true"
                        />
                      </template>
                    </Button>
                  </div>
                  <div ref="toSuggestions" />
                </div>

                <template v-if="showCcBcc">
                  <div class="flex flex-col">
                    <div class="flex min-h-13 items-start gap-2 px-4 py-3">
                      <span
                        class="text-ink-gray-5 flex min-h-7 w-10 shrink-0 items-center text-base"
                        >{{ __('Cc') }}</span
                      >
                      <RecipientInput
                        ref="ccInput"
                        v-model="mail.cc"
                        field="cc"
                        :suggestions-to="ccSuggestions"
                        class="min-w-0 flex-1"
                        @move="moveRecipient"
                        @show-cc-bcc="showCcBcc = true"
                      />
                    </div>
                    <div ref="ccSuggestions" />
                  </div>
                  <div class="flex flex-col">
                    <div class="flex min-h-13 items-start gap-2 px-4 py-3">
                      <span
                        class="text-ink-gray-5 flex min-h-7 w-10 shrink-0 items-center text-base"
                        >{{ __('Bcc') }}</span
                      >
                      <RecipientInput
                        v-model="mail.bcc"
                        field="bcc"
                        :suggestions-to="bccSuggestions"
                        class="min-w-0 flex-1"
                        @move="moveRecipient"
                        @show-cc-bcc="showCcBcc = true"
                      />
                    </div>
                    <div ref="bccSuggestions" />
                  </div>
                </template>

                <label class="flex min-h-13 cursor-text items-center px-4 py-2">
                  <input
                    ref="subjectInput"
                    v-model="mail.subject"
                    :placeholder="__('Subject')"
                    :aria-label="__('Subject')"
                    class="text-ink-gray-8 placeholder:text-ink-gray-4 min-w-0 flex-1 border-none bg-inherit p-0 text-base focus-visible:!ring-0"
                  />
                </label>
              </div>

              <div
                class="flex flex-1 cursor-text flex-col px-4 py-3 text-sm"
                @click="editor?.commands.focus('end')"
              >
                <EditorContent
                  :editor
                  class="prose-sm max-w-none [&_ol]:ps-7 [&_ul]:ps-7 [&_[contenteditable=true]]:outline-none"
                  @click.stop
                />

                <div class="mt-auto cursor-default space-y-2.5 pt-2.5" @click.stop>
                  <Button
                    v-if="mail.quoted_content"
                    variant="subtle"
                    size="md"
                    class="touch-target"
                    icon-left="lucide-align-left"
                    :label="__('Show quoted text')"
                    @click="openQuotedContent"
                  />

                  <a
                    v-for="(file, index) in attachments"
                    :key="index"
                    class="bg-surface-gray-2 text-ink-gray-6 flex cursor-pointer items-center rounded-4 p-2.5"
                    :href="file.file_url ?? undefined"
                    target="_blank"
                    @click="openAttachment(file.blob_id, file.type, file.filename)"
                  >
                    <span class="mr-1 truncate font-medium">
                      {{ file.filename }}
                    </span>
                    <span class="mr-1 shrink-0 font-extralight">
                      ({{ formatBytes(Number(file.size)) }})
                    </span>
                    <span
                      class="lucide-x ml-auto size-3.5 shrink-0"
                      role="button"
                      :aria-label="__('Remove')"
                      @click.stop.prevent="removeAttachment(index)"
                    />
                  </a>
                </div>
              </div>
            </div>
            <div
              class="z-20 flex shrink-0 items-center gap-2 px-3.5 pt-2"
              :style="{
                paddingBottom: `calc(0.75rem + max(0px, env(safe-area-inset-bottom) - ${keyboardBottom}px))`,
              }"
              @mousedown.prevent
            >
              <div
                class="bg-surface-elevation-2 flex h-12 min-w-0 flex-1 items-center gap-1 rounded-full border p-1 shadow-xl [&_button]:min-h-10 [&_button]:min-w-10 [&_button]:items-center [&_button]:justify-center [&_button]:rounded-full [&_span[class*=lucide-]]:size-5"
              >
                <Button
                  variant="ghost"
                  class="shrink-0"
                  :class="{ '!bg-surface-gray-3': formatting }"
                  :label="__('Formatting')"
                  :aria-pressed="formatting"
                  @click="formatting = !formatting"
                >
                  <template #icon>
                    <span class="lucide-a-large-small" aria-hidden="true" />
                  </template>
                </Button>
                <div
                  class="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none]"
                >
                  <EditorFixedMenu v-if="formatting" :items="formatMenu" class="shrink-0" />
                  <template v-else>
                    <ComposeAttachMenu
                      @select-files="onFilesSelected"
                      @attach-from-drive="attachFromDrive"
                    >
                      <Button variant="ghost" class="shrink-0" :label="__('Attach')">
                        <template #icon>
                          <span class="lucide-paperclip" aria-hidden="true" />
                        </template>
                      </Button>
                    </ComposeAttachMenu>
                    <EditorFixedMenu :items="INSERTS" class="shrink-0" />
                  </template>
                </div>
              </div>
              <Button
                variant="solid"
                class="!h-12 !w-12 shrink-0 select-none !rounded-full shadow-xl [-webkit-touch-callout:none]"
                :label="__('Send')"
                :disabled="isRecipientsEmpty || isUploading"
                :loading="isSending"
                @pointerdown="holdSend"
                @pointerup="letGoOfSend"
                @pointercancel="letGoOfSend"
                @pointerleave="letGoOfSend"
                @contextmenu.prevent
                @click="onSendClick"
              >
                <template #icon>
                  <span class="lucide-send-horizontal size-6" aria-hidden="true" />
                </template>
              </Button>
            </div>
          </template>
        </Editor>
      </ComposeDraftNotice>
    </div>

    <ScheduleSendModal v-model="showScheduleModal" :save="scheduleSend" />
  </div>
</template>

<script setup lang="ts">
import { useEventListener } from '@vueuse/core'
import { Button, Combobox } from 'frappe-ui'
import {
  Editor,
  EditorContent,
  EditorFixedMenu,
  InsertImage,
  InsertLink,
  Separator,
  type MenuItem,
} from 'frappe-ui/editor'
import { computed, inject, nextTick, onMounted, onUnmounted, ref, useTemplateRef, watch } from 'vue'
import { onBeforeRouteLeave, useRouter } from 'vue-router'

import ComposeAttachMenu from '@/apps/mail/components/ComposeAttachMenu.vue'
import ComposeDraftNotice from '@/apps/mail/components/ComposeDraftNotice.vue'
import ComposeSaveState from '@/apps/mail/components/ComposeSaveState.vue'
import RecipientInput from '@/apps/mail/components/Controls/RecipientInput.vue'
import ScheduleSendModal from '@/apps/mail/components/Modals/ScheduleSendModal.vue'
import ReminderMenu from '@/apps/mail/components/ReminderMenu.vue'
import { takePendingCompose } from '@/apps/mail/composables/composeHandoff'
import { useComposeMail } from '@/apps/mail/composables/useComposeMail'
import { takeDraftCopy } from '@/apps/mail/composables/useDraftRecovery'
import { useThreadReload } from '@/apps/mail/composables/useThreadReload'
import type { Attachment, Identity, UserResource } from '@/apps/mail/types'
import { formatBytes, raiseToast } from '@/apps/mail/utils'
import { provideAccountScope } from '@/apps/mail/utils/accountScope'
import { useListReload } from '@/apps/mail/utils/composables'
import { composeName } from '@/apps/mail/utils/composeName'
import { describeReminderTime, useMinuteClock } from '@/apps/mail/utils/datetime'
import { useEditorMenu } from '@/apps/mail/utils/editorMenu'
import { uploadFunction } from '@/apps/mail/utils/text-editor'
import AdaptiveDropdown from '@/platform/feedback/AdaptiveDropdown.vue'
import { leavePage } from '@/platform/history-entry'
import { useKeyboardInsets, useStillDocument } from '@/platform/keyboard-insets'
import { slideRouteChange } from '@/platform/page-slide'
import { translate as __ } from '@/platform/translation'
import { TransportError } from '@/platform/transport'

const { accountId } = defineProps<{ accountId?: string }>()
const scope = provideAccountScope(() => accountId)
const router = useRouter()

const composerRoot = useTemplateRef<HTMLElement>('composerRoot')
const textEditor = useTemplateRef('textEditor')
const toInput = useTemplateRef<{ setFocus: () => void }>('toInput')
const ccInput = useTemplateRef<{ setFocus: () => void }>('ccInput')
const subjectInput = useTemplateRef<HTMLInputElement>('subjectInput')
const scroller = useTemplateRef<HTMLElement>('scroller')

const toSuggestions = useTemplateRef<HTMLElement>('toSuggestions')
const ccSuggestions = useTemplateRef<HTMLElement>('ccSuggestions')
const bccSuggestions = useTemplateRef<HTMLElement>('bccSuggestions')

const user = inject<UserResource>('$user')
const { draft: handedOver, startAt, isPageLoad } = takePendingCompose()
const writtenBeforeReload = () => {
  const key: unknown = window.history.state?.draftKey
  const name = user?.data?.name
  if (!name) return undefined
  const place = { user: name, account: scope.accountId.value }
  if (typeof key === 'string') return takeDraftCopy({ ...place, key })
  return isPageLoad ? takeDraftCopy({ ...place, newest: true }) : undefined
}
const mailDetails = handedOver ?? writtenBeforeReload()
const { requestThreadReload } = useThreadReload()
const { requestListReload } = useListReload()

const { back } = router.options.history.state
const returnsToThread = typeof back === 'string' ? router.resolve(back).params.threadID : undefined

let leaving = false
const closeCompose = () => {
  if (leaving) return
  leaving = true
  if (back) void leavePage(router)
  else void router.replace('/mail')
}
let closedByComposer = false

const {
  mail,
  identities,
  showsFrom,
  isRecipientsEmpty,
  moveRecipient,
  saveState,
  keepAsNewDraft,
  leave,
  sendMail,
  isSending,
  discardMail,
  isUntouched,
  showScheduleModal,
  openScheduleModal,
  scheduleSend,
  remindAt,
  setRemindAt,
  openQuotedContent,
  openAttachment,
  attachFile,
  attachFromDrive,
  isUploading,
  trackUpload,
  uploadInlineImage,
  editorExtensions,
  editorContent,
  onEditorChange,
  onOpened,
} = useComposeMail({
  scope,
  mailDetails,
  reloadMails: () => {
    requestListReload()
    if (typeof returnsToThread === 'string') requestThreadReload(returnsToThread)
  },
  shownThread: () => (typeof returnsToThread === 'string' ? returnsToThread : undefined),
  close: () => {
    closedByComposer = true
    closeCompose()
  },
  isOpen: () => !leaving,
  host: () => textEditor.value,
  root: () => composerRoot.value,
  uploadInlineImage: uploadFunction,
})

const { height: viewportHeight, top: keyboardTop, bottom: keyboardBottom } = useKeyboardInsets()

const title = composeName(mailDetails)

watch(
  () => mail.draft_key,
  (draftKey) => window.history.replaceState({ ...window.history.state, draftKey }, ''),
  { immediate: true },
)

useStillDocument()

let dragFrom = { x: 0, y: 0 }
let dragScrolls: boolean | undefined
useEventListener(
  composerRoot,
  'touchstart',
  (event: TouchEvent) => {
    dragFrom = { x: event.touches[0].clientX, y: event.touches[0].clientY }
    dragScrolls = undefined
  },
  { passive: true },
)
useEventListener(
  composerRoot,
  'touchmove',
  (event: TouchEvent) => {
    if (dragScrolls === undefined) {
      const { clientX, clientY } = event.touches[0]
      const across = Math.abs(clientX - dragFrom.x) > Math.abs(clientY - dragFrom.y)
      dragScrolls = scrollsUnder(event.target, across)
    }
    if (!dragScrolls) event.preventDefault()
  },
  { passive: false },
)
const scrollsUnder = (target: EventTarget | null, across: boolean) => {
  for (let el = target instanceof Element ? target : null; el && el !== composerRoot.value;) {
    const overflow = across ? getComputedStyle(el).overflowX : getComputedStyle(el).overflowY
    const room = across ? el.scrollWidth - el.clientWidth : el.scrollHeight - el.clientHeight
    if ((overflow === 'auto' || overflow === 'scroll') && room > 0) return true
    el = el.parentElement
  }
  return false
}

const caretFromPoint = (x: number, y: number) => {
  const position = document.caretPositionFromPoint?.(x, y)
  if (position) return { node: position.offsetNode, offset: position.offset }
  const range = document.caretRangeFromPoint?.(x, y)
  return range ? { node: range.startContainer, offset: range.startOffset } : null
}

const focusWithoutReveal = (event: TouchEvent, x: number, y: number) => {
  const target = event.target instanceof Element ? event.target : null
  const editor = textEditor.value?.editor
  const body = editor?.view?.dom

  const quote = target?.closest?.('[contenteditable="true"]')
  if (body && quote instanceof HTMLElement && quote !== body && body.contains(quote)) {
    event.preventDefault()
    quote.focus({ preventScroll: true })
    const caret = caretFromPoint(x, y)
    if (caret && quote.contains(caret.node))
      document.getSelection()?.collapse(caret.node, caret.offset)
    return
  }

  if (body && target && body.contains(target)) {
    if (body.contains(document.activeElement)) return
    const pos = editor!.view.posAtCoords({ left: x, top: y })
    if (!pos) return

    event.preventDefault()
    editor!.commands.setTextSelection(pos.pos)
    body.focus({ preventScroll: true })
    return
  }

  const field = target?.closest?.('input, textarea')
  if (!(field instanceof HTMLElement) || field === document.activeElement) return

  event.preventDefault()
  field.focus({ preventScroll: true })
}

const TAP_SLOP = 10
const TAP_MS = 400
const GLIDING_MS = 100
let scrolledAt = -Infinity
const noteScroll = (event: Event) => (scrolledAt = event.timeStamp)
let tapFrom: { x: number; y: number; at: number } | undefined
const startTap = (event: TouchEvent) => {
  const { clientX, clientY } = event.touches[0]
  const gliding = event.timeStamp - scrolledAt < GLIDING_MS
  tapFrom =
    event.touches.length === 1 && !gliding
      ? { x: clientX, y: clientY, at: event.timeStamp }
      : undefined
}
const endTap = (event: TouchEvent) => {
  const from = tapFrom
  tapFrom = undefined
  const { clientX: x, clientY: y } = event.changedTouches[0]
  if (!from || event.timeStamp - from.at > TAP_MS) return
  if (Math.hypot(x - from.x, y - from.y) > TAP_SLOP) return
  focusWithoutReveal(event, x, y)
}

const onFocusIn = (event: FocusEvent) =>
  reveal(event.target instanceof Element ? event.target : null)

const reveal = (node: Element | null) => {
  const box = scroller.value
  if (!box || !node || !box.contains(node)) return

  const editor = textEditor.value?.editor
  const rect =
    editor && node === editor.view?.dom
      ? editor.view.coordsAtPos(editor.state.selection.head)
      : node.getBoundingClientRect()

  const view = box.getBoundingClientRect()
  const margin = 24

  if (rect.bottom > view.bottom - margin) box.scrollTop += rect.bottom - view.bottom + margin
  else if (rect.top < view.top + margin) box.scrollTop -= view.top + margin - rect.top
}

watch(viewportHeight, () => reveal(document.activeElement), { flush: 'post' })
const menu = useEditorMenu()

const INSERTS: MenuItem[] = [InsertImage, InsertLink]
const formatting = ref(false)
const formatMenu = computed(() => {
  const items = menu.value.filter((item) => !INSERTS.includes(item))
  while (items.at(-1) === Separator) items.pop()
  return items
})

const identityOptions = computed(
  () =>
    identities.value.data?.map((i: Identity) => ({
      label: `${i._name} <${i.email}>`,
      value: i.email,
    })) ?? [],
)

const showCcBcc = ref(!!mailDetails?.cc?.length || !!mailDetails?.bcc?.length)
watch(showCcBcc, (open) => open && nextTick(() => ccInput.value?.setFocus()))

const attachments = computed(() =>
  mail.attachments.filter((file: Attachment) => file.disposition === 'attachment'),
)

const removeAttachment = (index: number) => {
  const file = attachments.value[index]
  mail.attachments.splice(mail.attachments.indexOf(file), 1)
}

const onFilesSelected = async (files: File[]) => {
  for (const file of files) {
    try {
      const doc = await trackUpload(file.name, uploadFunction(file))
      attachFile(doc, file.type)
    } catch (error) {
      raiseToast(
        (error instanceof TransportError &&
        error.type !== 'NetworkError' &&
        error.type !== 'AbortError'
          ? __(error.message)
          : null) || __('Could not attach {0}', [file.name]),
        'error',
      )
    }
  }
}

const ACTIONS = [
  { label: __('Schedule send'), onClick: () => openScheduleModal(), icon: 'lucide-calendar-clock' },
  {
    label: __('Discard'),
    onClick: () => discardMail(),
    icon: 'lucide-trash-2',
    theme: 'red' as const,
  },
]

const now = useMinuteClock()
const remindLabel = computed(() =>
  remindAt.value ? describeReminderTime(remindAt.value, now.value) : __('Remind me if no reply'),
)

let holdTimer: ReturnType<typeof setTimeout> | undefined
let held = false
const holdSend = () => {
  held = false
  holdTimer = setTimeout(() => {
    held = true
    openScheduleModal()
  }, 450)
}
const letGoOfSend = () => clearTimeout(holdTimer)
const onSendClick = () => {
  if (held) held = false
  else void sendMail()
}

onMounted(() => {
  onOpened()

  if (startAt === 'to') toInput.value?.setFocus()
  else if (mailDetails?.in_reply_to) textEditor.value?.editor?.commands.focus()
  else if (!isRecipientsEmpty.value && !mail.subject) subjectInput.value?.focus()
  else toInput.value?.setFocus()
})

onBeforeRouteLeave(() => {
  leaving = true
  if (!closedByComposer && isUntouched.value) void discardMail()
  return slideRouteChange(router, 'down')
})

onUnmounted(() => void leave())
</script>
