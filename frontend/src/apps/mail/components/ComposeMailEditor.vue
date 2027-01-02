<template>
  <div
    ref="composerRoot"
    class="relative flex w-full flex-col"
    :inert="isLocked || undefined"
    :class="[{ 'opacity-50': isLocked }, fillsHost || windowed ? 'sm:min-h-0 sm:flex-1' : '']"
    @dragenter.prevent="handleDragEnter"
    @dragover.prevent="handleDragOver"
    @dragleave.prevent="handleDragLeave"
    @drop.prevent="handleDrop"
  >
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
          <template v-if="!isMobile">
            <div class="max-h-[40vh] min-h-0 shrink-0 overflow-y-auto">
              <div
                v-if="showsFromAndSubject && showsFrom"
                class="flex items-center gap-2 border-b px-4 py-2"
                :class="{ 'border-transparent': isDragging }"
              >
                <span class="text-ink-gray-5 flex h-7 w-10 shrink-0 items-center text-base">
                  {{ __('From') }}
                </span>
                <Combobox
                  :model-value="mail.from_email"
                  :options="identityOptions"
                  trigger="button"
                  variant="ghost"
                  class="-ml-[9px] min-w-0 max-w-full !text-ink-gray-8"
                  @update:model-value="mail.from_email = typeof $event === 'string' ? $event : ''"
                />
              </div>
              <div
                class="flex items-start gap-2 border-b px-4 py-2"
                :class="{ 'border-transparent': isDragging }"
              >
                <Dropdown v-if="isInThread && mailDetails?.type" :options="localDraftActions">
                  <Button
                    variant="ghost"
                    class="-ml-1.5"
                    :icon="TYPE_ICON_MAP[mailDetails.type]"
                    :aria-label="__('Reply type')"
                  />
                </Dropdown>
                <Tooltip :text="__('Select from contacts')">
                  <button
                    type="button"
                    class="text-ink-gray-5 hover:text-ink-gray-8 flex h-7 w-10 shrink-0 items-center text-base"
                    @click="insertContacts('to')"
                  >
                    {{ __('To') }}
                  </button>
                </Tooltip>
                <RecipientInput
                  ref="toInput"
                  v-model="mail.to"
                  field="to"
                  @move="moveRecipient"
                  @show-cc-bcc="showCcBcc = true"
                />
                <ComposeSaveState v-if="isInThread" :state="saveState" brief class="h-7" />
                <Button
                  v-if="!(mail.cc?.length || mail.bcc?.length)"
                  variant="ghost"
                  class="shrink-0"
                  :label="__('Cc and Bcc')"
                  :tooltip="__('Cc and Bcc')"
                  :aria-expanded="showCcBcc"
                  @click="toggleCcBcc"
                >
                  <template #icon>
                    <span
                      :class="showCcBcc ? 'lucide-chevron-up' : 'lucide-chevron-down'"
                      class="text-ink-gray-5 h-4 w-4"
                      aria-hidden="true"
                    />
                  </template>
                </Button>
                <Button
                  v-if="isInThread && showsFromAndSubject"
                  variant="ghost"
                  class="shrink-0"
                  :tooltip="__('Open in a window')"
                  :aria-label="__('Open in a window')"
                  :disabled="isLoading"
                  @click="popOut()"
                >
                  <template #icon>
                    <span class="lucide-external-link text-ink-gray-5 h-4 w-4" aria-hidden="true" />
                  </template>
                </Button>
              </div>
              <template v-if="showCcBcc">
                <div
                  class="flex items-start gap-2 border-b px-4 py-2"
                  :class="{ 'border-transparent': isDragging }"
                >
                  <Tooltip :text="__('Select from contacts')">
                    <button
                      type="button"
                      class="text-ink-gray-5 hover:text-ink-gray-8 flex h-7 w-10 shrink-0 items-center text-base"
                      @click="insertContacts('cc')"
                    >
                      {{ __('Cc') }}
                    </button>
                  </Tooltip>
                  <RecipientInput
                    ref="ccInput"
                    v-model="mail.cc"
                    field="cc"
                    @move="moveRecipient"
                  />
                </div>
                <div
                  class="flex items-start gap-2 border-b px-4 py-2"
                  :class="{ 'border-transparent': isDragging }"
                >
                  <Tooltip :text="__('Select from contacts')">
                    <button
                      type="button"
                      class="text-ink-gray-5 hover:text-ink-gray-8 flex h-7 w-10 shrink-0 items-center text-base"
                      @click="insertContacts('bcc')"
                    >
                      {{ __('Bcc') }}
                    </button>
                  </Tooltip>
                  <RecipientInput v-model="mail.bcc" field="bcc" @move="moveRecipient" />
                </div>
              </template>
            </div>
            <input
              v-if="showsFromAndSubject"
              ref="subjectInput"
              v-model="mail.subject"
              :placeholder="__('Subject')"
              :aria-label="__('Subject')"
              class="border-outline-gray-1 text-ink-gray-9 placeholder:text-ink-gray-4 focus:border-outline-gray-1 h-11 w-full shrink-0 border-0 border-b bg-transparent px-4 text-base focus:ring-0"
              :class="{ 'border-transparent': isDragging }"
            />
          </template>
          <div
            v-else
            class="flex flex-col gap-2.5 border-b px-3 py-2.5"
            :class="{ 'border-transparent': isDragging }"
          >
            <div v-if="showsFrom || isInThread" class="flex justify-between gap-2">
              <div v-if="showsFrom" class="flex items-center gap-2">
                <span class="text-ink-gray-4 text-sm">{{ __('From') }}</span>
                <Combobox
                  :model-value="mail.from_email"
                  :options="identityOptions"
                  trigger="button"
                  class="min-w-0 max-w-full !text-ink-gray-8"
                  @update:model-value="mail.from_email = typeof $event === 'string' ? $event : ''"
                />
              </div>
              <ComposeSaveState v-if="isInThread" :state="saveState" brief class="ml-auto h-7" />
              <Button
                v-if="isInThread"
                variant="ghost"
                :aria-label="__('Open in a window')"
                :disabled="isLoading"
                @click="popOut()"
              >
                <template #icon>
                  <span class="lucide-external-link text-ink-gray-5 h-4 w-4" aria-hidden="true" />
                </template>
              </Button>
            </div>
            <div class="flex items-start gap-2">
              <Dropdown v-if="isInThread && mailDetails?.type" :options="localDraftActions">
                <Button
                  variant="ghost"
                  :icon="TYPE_ICON_MAP[mailDetails.type]"
                  :aria-label="__('Reply type')"
                />
              </Dropdown>
              <div class="flex flex-1 flex-col gap-2.5">
                <div class="flex gap-2">
                  <Tooltip :text="__('Select from contacts')">
                    <span
                      class="text-ink-gray-4 cursor-pointer text-sm leading-7 hover:underline"
                      @click="insertContacts('to')"
                    >
                      {{ __('To') }}
                    </span>
                  </Tooltip>
                  <RecipientInput
                    ref="toInput"
                    v-model="mail.to"
                    field="to"
                    @move="moveRecipient"
                    @show-cc-bcc="showCcBcc = true"
                  />
                  <div class="flex gap-1.5">
                    <Button
                      v-if="!(mail.cc?.length || mail.bcc?.length)"
                      variant="ghost"
                      class="shrink-0"
                      :label="__('Cc and Bcc')"
                      :tooltip="__('Cc and Bcc')"
                      :aria-expanded="showCcBcc"
                      @click="toggleCcBcc"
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
                </div>
                <template v-if="showCcBcc">
                  <div class="flex gap-2">
                    <Tooltip :text="__('Select from contacts')">
                      <span
                        class="text-ink-gray-4 cursor-pointer text-sm leading-7 hover:underline"
                        @click="insertContacts('cc')"
                      >
                        {{ __('Cc') }}
                      </span>
                    </Tooltip>
                    <RecipientInput
                      ref="ccInput"
                      v-model="mail.cc"
                      field="cc"
                      @move="moveRecipient"
                    />
                  </div>
                  <div class="flex gap-2">
                    <Tooltip :text="__('Select from contacts')">
                      <span
                        class="text-ink-gray-4 cursor-pointer text-sm leading-7 hover:underline"
                        @click="insertContacts('bcc')"
                      >
                        {{ __('Bcc') }}
                      </span>
                    </Tooltip>
                    <RecipientInput v-model="mail.bcc" field="bcc" @move="moveRecipient" />
                  </div>
                </template>
              </div>
            </div>
            <label
              v-if="!isInThread || !mailDetails?.type || isMobile"
              class="flex cursor-text items-center gap-2"
            >
              <span class="text-ink-gray-4 text-sm">{{ __('Subject') }}</span>
              <input
                ref="subjectInput"
                v-model="mail.subject"
                class="flex-1 cursor-text border-none bg-inherit text-base focus-visible:!ring-0"
              />
            </label>
          </div>
          <div
            class="relative flex cursor-text flex-col border-2 border-transparent px-3 py-2.5 text-sm sm:overflow-y-auto sm:px-4 sm:py-3"
            :class="{
              'flex-1': !windowed || expanded,
              'h-72 min-h-16 shrink': windowed && !expanded,
              'min-h-0': windowed && expanded,
              'max-h-96 min-h-32': isInThread && !fillsHost,
              'sm:min-h-0': fillsHost,
              '!border-outline-gray-3 rounded-4 border-dashed': isDragging,
            }"
            @click="editor?.commands.focus('end')"
          >
            <div
              v-if="isDragging"
              class="bg-surface-gray-1/90 text-ink-gray-3 absolute inset-0 z-50 flex flex-col items-center justify-center space-y-1 rounded-4"
            >
              <span class="lucide-upload-cloud h-12 w-12" aria-hidden="true" />
              <p class="text-lg-semibold">{{ __('Drop files to upload') }}</p>
            </div>

            <EditorContent
              :editor
              class="prose-sm max-w-none [&_ol]:ps-7 [&_ul]:ps-7 [&_[contenteditable=true]]:outline-none"
              :class="{ 'opacity-30': isDragging }"
              @click.stop
            />

            <div
              class="mt-auto cursor-default space-y-2.5 pt-2.5"
              :class="{ 'opacity-30': isDragging }"
              @click.stop
            >
              <Button
                v-if="mail?.quoted_content"
                variant="subtle"
                icon-left="lucide-align-left"
                :label="__('Show quoted text')"
                @click="openQuotedContent"
              />

              <div
                v-if="attachedFiles.length || uploadingFiles.length"
                class="flex flex-wrap gap-2"
              >
                <Tooltip
                  v-for="file in attachedFiles"
                  :key="`${file.blob_id}:${file.file_url}`"
                  :text="nameOf(file)"
                >
                  <AttachmentCapsule
                    :file-name="nameOf(file)"
                    :type="file.type"
                    :size="sizeOf(file)"
                    removable
                    truncate-middle
                    class="max-w-64"
                    @click="openFile(file)"
                    @remove="mail.attachments.splice(mail.attachments.indexOf(file), 1)"
                  />
                </Tooltip>
                <Tooltip
                  v-for="(upload, id) in uploadingFiles"
                  :key="`upload-${id}`"
                  :text="upload.name"
                >
                  <AttachmentCapsule
                    :file-name="upload.name"
                    :progress="upload.progress"
                    truncate-middle
                    class="max-w-64 !cursor-default"
                  />
                </Tooltip>
              </div>
            </div>
          </div>
          <ComposeMailToolbar
            :is-recipients-empty
            :is-uploading
            :is-sending
            class="border-t sm:px-4 sm:pb-2.5"
            :class="{ 'border-transparent': isDragging }"
            :remind-at="remindAt"
            @select-files="(files: File[]) => uploadFiles(files)"
            @attach-from-drive="attachFromDrive"
            @append-emoji="(emoji: string) => appendEmoji(emoji)"
            @discard-mail="discardMail"
            @send-mail="sendMail"
            @schedule-send="openScheduleModal"
            @remind="setRemindAt"
            @clear-remind="setRemindAt()"
          />
        </template>
      </Editor>
    </ComposeDraftNotice>
  </div>

  <ContactsModal
    v-model="showContactsModal"
    @insert="(selections) => mail[insertContactsInto].push(...selections)"
  />
  <ScheduleSendModal v-model="showScheduleModal" :save="scheduleSend" />
</template>

<script setup lang="ts">
import { Button, Combobox, Dropdown, Tooltip, UploadError, useFileUpload } from 'frappe-ui'
import { Editor, EditorContent } from 'frappe-ui/editor'
import {
  reactive,
  computed,
  inject,
  nextTick,
  onBeforeUnmount,
  onMounted,
  onUnmounted,
  ref,
  useTemplateRef,
  watch,
} from 'vue'

import AttachmentCapsule from '@/apps/mail/components/AttachmentCapsule.vue'
import ComposeDraftNotice from '@/apps/mail/components/ComposeDraftNotice.vue'
import ComposeMailToolbar from '@/apps/mail/components/ComposeMailToolbar.vue'
import ComposeSaveState from '@/apps/mail/components/ComposeSaveState.vue'
import { useComposeMail } from '@/apps/mail/composables/useComposeMail'
import type {
  Attachment,
  ComposeMailData,
  File as FileDoc,
  Identity,
  UserResource,
} from '@/apps/mail/types'
import { formatBytes, isOverlayPresent, raiseToast } from '@/apps/mail/utils'
import { useScreenSize } from '@/apps/mail/utils/composables'
import type { RecipientField } from '@/apps/mail/utils/recipientFields'
import { uploadFunction } from '@/apps/mail/utils/text-editor'
import { translate as __ } from '@/platform/translation'

import RecipientInput from './Controls/RecipientInput.vue'
import ContactsModal from './Modals/ContactsModal.vue'
import ScheduleSendModal from './Modals/ScheduleSendModal.vue'

const show = defineModel<boolean>()
const {
  reloadMails,
  showSent,
  mailDetails,
  isInThread = false,
  expanded = false,
  fillsHost = false,
  closesWithPage = false,
} = defineProps<{
  reloadMails: () => void
  showSent?: () => Promise<void>
  mailDetails?: ComposeMailData
  isInThread?: boolean
  expanded?: boolean
  fillsHost?: boolean
  closesWithPage?: boolean
}>()
const emit = defineEmits([
  'discardMail',
  'discardStarted',
  'reply',
  'replyAll',
  'forward',
  'popOut',
])
const { isMobile } = useScreenSize()
const windowed = computed(() => !isInThread && !isMobile.value)
const showsFromAndSubject = computed(() => !isInThread || !mailDetails?.type)
const composerRoot = useTemplateRef<HTMLElement>('composerRoot')
const textEditor = useTemplateRef('textEditor')
const toInput = useTemplateRef('toInput')
const ccInput = useTemplateRef('ccInput')
const subjectInput = useTemplateRef<HTMLInputElement>('subjectInput')
type FileUpload = ReturnType<typeof useFileUpload> & { name: string; size: number }
const fileUploads = ref<FileUpload[]>([])
const user = inject<UserResource>('$user')
if (!user) throw new Error('Missing required user provider')

const refuseOversized = (file: File) => {
  const limit = user.data?.max_attachment_size
  if (!limit || file.size <= limit) return false
  raiseToast(
    __('{0} is {1}. Mail can attach files up to {2}.', [
      file.name,
      formatBytes(file.size),
      formatBytes(limit),
    ]),
    'error',
  )
  return true
}

const uploadFailure = (file: File, reason: unknown) =>
  reason instanceof UploadError && reason.messages.length
    ? reason.messages.join('\n')
    : __('Could not upload {0}', [file.name])
const uploadSizedImage = async (file: File) => {
  if (refuseOversized(file)) throw new Error(__('{0} is too large to attach.', [file.name]))
  return uploadFunction(file)
}

let leaving = false
onBeforeUnmount(() => {
  if (closesWithPage) leaving = true
})
const {
  mail,
  identities,
  showsFrom,
  isLoading,
  isRecipientsEmpty,
  moveRecipient,
  onOpened,
  saveState,
  keepAsNewDraft,
  leave,
  handOff,
  isOver,
  payListDebt,
  sendMail,
  isSending,
  discardMail,
  isUntouched,
  onClosed,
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
  appendEmoji,
  editorContent,
  onEditorChange,
} = useComposeMail({
  mailDetails,
  isInThread,
  reloadMails,
  showSent,
  close: () => (show.value = false),
  isOpen: () => !!show.value && !leaving,
  onDiscardUnsaved: () => emit('discardMail'),
  onDiscardStarted: () => emit('discardStarted'),
  host: () => textEditor.value,
  root: () => composerRoot.value,
  uploadInlineImage: uploadSizedImage,
})

const identityOptions = computed(() =>
  (identities.value.data ?? []).map((i: Identity) => ({
    label: `${i._name} <${i.email}>`,
    value: i.email,
  })),
)

const isLocked = computed(() => isSending.value || !show.value)
watch(show, (open) => !open && onClosed())
type ComposeAttachment = Attachment & { file_name?: string; file_size?: number; name?: string }
const nameOf = (file: ComposeAttachment) => file.file_name || file.filename || file.name || ''
const sizeOf = (file: ComposeAttachment) => Number(file.file_size || file.size) || undefined

const attachedFiles = computed<ComposeAttachment[]>(() =>
  mail.attachments.filter((file: Attachment) => file.disposition === 'attachment'),
)
const uploadingFiles = computed(() => fileUploads.value.filter((upload) => upload.isUploading))
const openFile = (file: ComposeAttachment) =>
  file.blob_id
    ? openAttachment(file.blob_id, file.type, nameOf(file))
    : window.open(file.file_url ?? undefined, '_blank')

const showContactsModal = ref(false)
const insertContactsInto = ref<RecipientField>('to')
const insertContacts = (insertInto: RecipientField) => {
  insertContactsInto.value = insertInto
  showContactsModal.value = true
}
const showCcBcc = ref(!!mailDetails?.cc?.length || !!mailDetails?.bcc?.length)
const toggleCcBcc = () => {
  showCcBcc.value = !showCcBcc.value
  if (showCcBcc.value) nextTick(() => ccInput.value?.setFocus())
}

onMounted(() => {
  onOpened()
  if (mailDetails?.in_reply_to) return textEditor.value?.editor?.commands.focus()

  setTimeout(() => {
    if (!isRecipientsEmpty.value && !mail.subject && subjectInput.value) subjectInput.value.focus()
    else toInput.value?.setFocus()
  }, 50)
})

let handedOff = false
const popOut = () => {
  handedOff = true
  emit('popOut', handOff())
}
const passOn = () => {
  if (isSending.value || isOver()) return undefined
  handedOff = true
  const draft = handOff()
  if (!draft.restored) payListDebt()
  return draft
}

onUnmounted(async () => {
  if (handedOff) return
  await leave()
  payListDebt()
})

defineExpose({
  mail,
  passOn,
  sendMail,
  discardMail,
  isUntouched,
  saveState,
  openScheduleModal,
})

const localDraftActions = computed(() => [
  {
    group: '',
    options: [
      {
        label: __('Reply'),
        icon: 'lucide-reply',
        onClick: () => emit('reply'),
      },
      {
        label: __('Reply all'),
        icon: 'lucide-reply-all',
        onClick: () => emit('replyAll'),
      },
      {
        label: __('Forward'),
        icon: 'lucide-forward',
        onClick: () => emit('forward'),
      },
    ],
  },
  {
    group: '',
    options: [
      {
        label: __('Pop out'),
        icon: 'lucide-external-link',
        onClick: () => popOut(),
        condition: () => !isLoading.value,
      },
    ],
  },
])
const TYPE_ICON_MAP = {
  reply: 'lucide-reply',
  replyAll: 'lucide-reply-all',
  forward: 'lucide-forward',
}

const ownsEvent = (e: KeyboardEvent) => {
  const target = e.target instanceof Node ? e.target : null
  return !!target && !!composerRoot.value?.contains(target)
}
const handleKeydown = (e: KeyboardEvent) => {
  if (!show.value || (isInThread && isOverlayPresent())) return
  if (!ownsEvent(e)) return
  handleSendShortcut(e)
  handleDiscardShortcut(e)
}

const handleSendShortcut = (e: KeyboardEvent) => {
  if (!(e.metaKey || e.ctrlKey) || e.key !== 'Enter') return
  e.preventDefault()
  if (e.shiftKey) openScheduleModal()
  else sendMail()
}
const handleDiscardShortcut = (e: KeyboardEvent) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'd') {
    e.preventDefault()
    discardMail()
  }
}
onMounted(() => window.addEventListener('keydown', handleKeydown, true))
onUnmounted(() => window.removeEventListener('keydown', handleKeydown, true))

const isDragging = ref(false)
let dragCounter = 0
const handleDragEnter = (e: DragEvent) => {
  e.preventDefault()
  if (saveState.value.status === 'gone') return
  dragCounter++
  if (e.dataTransfer?.types.includes('Files')) isDragging.value = true
}
const handleDragOver = (e: DragEvent) => {
  e.preventDefault()
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
}
const handleDragLeave = (e: DragEvent) => {
  e.preventDefault()
  dragCounter--
  if (dragCounter === 0) isDragging.value = false
}
const handleDrop = (e: DragEvent) => {
  e.preventDefault()
  isDragging.value = false
  dragCounter = 0
  const files = Array.from(e.dataTransfer?.files ?? [])
  uploadFiles(files)
}
const uploadFiles = async (files: File[]) => {
  if (saveState.value.status === 'gone') return
  const accepted = files.filter((file) => !refuseOversized(file))
  if (!accepted.length) return
  const results = await Promise.allSettled(
    accepted.map((file) => trackUpload(file.name, uploadFile(file))),
  )
  results.forEach((res, i) => {
    if (res.status === 'rejected') raiseToast(uploadFailure(accepted[i], res.reason), 'error')
  })
}
const uploadFile = async (file: File) => {
  const fileUpload = useFileUpload()
  fileUploads.value.push(reactive({ name: file.name, size: file.size, ...fileUpload }))
  // SAFETY: this Suite upload endpoint returns a Frappe File document; attachFile reads its file_name/file_url/file_size fields.
  const doc = (await fileUpload.upload(file, {
    private: true,
    folder: 'Home/Frappe Mail',
    upload_endpoint: '/api/method/suite.mail.api.mail.upload_file',
  })) as FileDoc
  attachFile(doc, file.type)
}
</script>
