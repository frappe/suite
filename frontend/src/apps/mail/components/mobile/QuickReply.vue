<template>
  <DefineSend>
    <Button
      variant="solid"
      size="lg"
      class="shrink-0 !rounded-full"
      :label="__('Send')"
      :disabled="isRecipientsEmpty || isUploading"
      :loading="isSending"
      @click="sendMail()"
    >
      <template #icon>
        <span class="lucide-send-horizontal size-5" aria-hidden="true" />
      </template>
    </Button>
  </DefineSend>
  <Teleport :to="overlayLayer ?? 'body'">
    <div
      class="pointer-events-none fixed inset-x-0 z-30 flex flex-col justify-end"
      :style="{ top: `${keyboardTop}px`, height: `${viewportHeight}px` }"
    >
      <div
        ref="suggestions"
        class="bg-surface-elevation-2 pointer-events-auto mx-3.5 max-h-72 overflow-y-auto rounded-[24px] border py-1 shadow-xl [&:not(:has(li))]:hidden"
      />
      <div ref="lift" class="relative">
        <div
          ref="bar"
          class="pointer-events-auto px-3.5 pt-2"
          :style="{
            paddingBottom: `calc(0.75rem + max(0px, env(safe-area-inset-bottom) - ${keyboardBottom}px))`,
          }"
          :inert="isSending || undefined"
          @focusout="onFocusOut"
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
                class="bg-surface-elevation-2 rounded-[24px] border shadow-xl"
                :class="{ '*:opacity-50': isSending }"
                @mousedown="keepFocus"
              >
                <ComposeDraftNotice
                  inline
                  :is-gone="saveState.status === 'gone'"
                  @keep-as-new="keepAsNewDraft"
                  @discard="discardMail"
                >
                  <div class="flex items-start gap-1 px-1 py-[3px]">
                    <Button
                      variant="ghost"
                      size="lg"
                      class="text-ink-gray-5 shrink-0 !rounded-full"
                      :label="__('Discard')"
                      @click="discard"
                    >
                      <template #icon>
                        <span class="lucide-x size-5" aria-hidden="true" />
                      </template>
                    </Button>
                    <div v-if="isForward" class="flex min-w-0 flex-1 items-start gap-2 py-1.5">
                      <span class="text-ink-gray-5 shrink-0 text-base leading-7">{{
                        __('To')
                      }}</span>
                      <RecipientInput
                        ref="toInput"
                        v-model="mail.to"
                        field="to"
                        :suggestions-to="suggestions"
                        :movable="false"
                        class="min-w-0 flex-1"
                        @move="moveRecipient"
                      />
                    </div>
                    <button
                      v-else
                      type="button"
                      class="flex h-10 min-w-0 flex-1 items-center gap-2 text-base"
                      :aria-label="__('Change recipients')"
                      @click="expand('to')"
                    >
                      <span class="text-ink-gray-5 shrink-0">{{ __('To') }}</span>
                      <span class="text-ink-gray-8 truncate">{{ recipientNames }}</span>
                    </button>
                    <ComposeSaveState
                      v-if="saveState.isFailing"
                      :state="saveState"
                      brief
                      class="h-10"
                    />
                    <Button
                      variant="ghost"
                      size="lg"
                      class="text-ink-gray-5 shrink-0 !rounded-full"
                      :label="__('Expand')"
                      @click="expand()"
                    >
                      <template #icon>
                        <span class="lucide-maximize-2 size-4" aria-hidden="true" />
                      </template>
                    </Button>
                    <ReuseSend v-if="isForward" />
                  </div>
                  <div v-if="!isForward" class="flex items-end">
                    <EditorContent
                      :editor
                      class="prose-sm max-h-40 min-w-0 max-w-none flex-1 overflow-y-auto pb-3 pl-12 [&_[contenteditable=true]]:outline-none"
                    />
                    <div class="shrink-0 px-1 pb-[3px]">
                      <ReuseSend />
                    </div>
                  </div>
                </ComposeDraftNotice>
              </div>
            </template>
          </Editor>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { createReusableTemplate, useResizeObserver } from '@vueuse/core'
import { Button, usePortalTarget } from 'frappe-ui'
import { Editor, EditorContent } from 'frappe-ui/editor'
import { computed, onMounted, onUnmounted, useTemplateRef, watch } from 'vue'

import ComposeDraftNotice from '@/apps/mail/components/ComposeDraftNotice.vue'
import ComposeSaveState from '@/apps/mail/components/ComposeSaveState.vue'
import RecipientInput from '@/apps/mail/components/Controls/RecipientInput.vue'
import type { PendingCompose } from '@/apps/mail/composables/composeHandoff'
import { useComposeMail } from '@/apps/mail/composables/useComposeMail'
import type { ComposeMailData, DraftRecipient } from '@/apps/mail/types'
import { uploadFunction } from '@/apps/mail/utils/text-editor'
import { useKeyboardInsets, useStillDocument } from '@/platform/keyboard-insets'
import { liftToastsOver } from '@/platform/phone-chrome'
import { translate as __ } from '@/platform/translation'

const { mailDetails, reloadMails, showSent } = defineProps<{
  mailDetails: ComposeMailData
  reloadMails: () => void
  showSent: () => Promise<void>
}>()
const emit = defineEmits<{
  close: []
  expand: [mail: ComposeMailData, startAt?: PendingCompose['startAt']]
  cover: [px: number]
}>()

const [DefineSend, ReuseSend] = createReusableTemplate()
const overlayLayer = usePortalTarget()
const textEditor = useTemplateRef('textEditor')
const toInput = useTemplateRef<{ setFocus: () => void }>('toInput')
const bar = useTemplateRef<HTMLElement>('bar')
const lift = useTemplateRef<HTMLElement>('lift')
liftToastsOver(lift)
const suggestions = useTemplateRef<HTMLElement>('suggestions')
const { height: viewportHeight, top: keyboardTop, bottom: keyboardBottom } = useKeyboardInsets()
useStillDocument()

let closed = false
const {
  mail,
  isRecipientsEmpty,
  moveRecipient,
  saveState,
  keepAsNewDraft,
  leave,
  handOff,
  sendMail,
  isSending,
  discardMail,
  isUntouched,
  isUploading,
  uploadInlineImage,
  editorExtensions,
  editorContent,
  onEditorChange,
  onOpened,
  payListDebt,
} = useComposeMail({
  mailDetails,
  isInThread: true,
  autosave: mailDetails.type !== 'forward',
  reloadMails,
  showSent,
  close: () => {
    closed = true
    emit('close')
  },
  isOpen: () => !closed,
  host: () => textEditor.value,
  root: () => bar.value,
  uploadInlineImage: uploadFunction,
})

const isForward = computed(() => mailDetails.type === 'forward')
const recipientNames = computed(() =>
  [...(mail.to ?? []), ...(mail.cc ?? [])]
    .map((recipient: DraftRecipient) => recipient.display_name?.split(/\s+/)[0] || recipient.email)
    .join(', '),
)
const expand = (startAt?: PendingCompose['startAt']) => {
  closed = true
  emit('expand', handOff(), startAt)
}

const discard = () => {
  if (!isForward.value) return discardMail()
  closed = true
  emit('close')
}

const onFocusOut = (event: FocusEvent) => {
  const to = event.relatedTarget
  if (closed || (to instanceof Node && bar.value?.contains(to))) return
  if (isUntouched.value) void discardMail()
}

const keepFocus = (event: MouseEvent) => {
  if (event.target instanceof Element && event.target.closest('button')) event.preventDefault()
}

const reportCover = () => emit('cover', (bar.value?.offsetHeight ?? 0) + keyboardBottom.value)
useResizeObserver(bar, reportCover)
watch(keyboardBottom, reportCover)

onMounted(() => {
  onOpened()
  if (isForward.value) toInput.value?.setFocus()
  else textEditor.value?.editor?.commands.focus('start')
})
onUnmounted(async () => {
  if (closed || isForward.value) return
  if (isUntouched.value) return void discardMail()
  await leave()
  payListDebt()
})
</script>
