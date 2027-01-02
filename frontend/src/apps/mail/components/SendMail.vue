<template>
  <Teleport :to="overlayLayer ?? 'body'">
    <Transition
      enter-from-class="opacity-0"
      enter-active-class="transition-opacity duration-150 ease-out"
      leave-active-class="transition-opacity duration-100 ease-in"
      leave-to-class="opacity-0"
    >
      <div
        v-if="show && expanded && !minimised"
        class="bg-black-overlay-200 dark:bg-black-overlay-700 fixed inset-0 z-40"
        @click="leaveExpanded"
      />
    </Transition>
    <Transition
      appear
      enter-from-class="translate-y-2 opacity-0"
      enter-active-class="transition duration-150 ease-out"
      leave-active-class="transition duration-100 ease-in"
      leave-to-class="translate-y-2 opacity-0"
    >
      <section
        v-if="show"
        role="dialog"
        :aria-label="windowName"
        class="border-outline-gray-2 bg-surface-base fixed z-40 flex flex-col rounded-6 border shadow-xl"
        :class="
          minimised
            ? 'bottom-4 right-4 w-112 max-w-[calc(100vw-2rem)]'
            : expanded
              ? 'inset-0 m-auto h-[min(85vh,760px)] w-[min(960px,calc(100vw-4rem))]'
              : 'bottom-4 right-4 max-h-[calc(100vh-2rem)] w-[600px] max-w-[calc(100vw-2rem)]'
        "
      >
        <header
          class="border-outline-gray-1 bg-surface-gray-2 flex h-10 shrink-0 items-center gap-1 pl-4 pr-1.5"
          :class="
            minimised ? 'cursor-pointer select-none rounded-[11px]' : 'rounded-t-[11px] border-b'
          "
          :role="minimised ? 'button' : undefined"
          :tabindex="minimised ? 0 : undefined"
          :aria-label="minimised ? __('Restore') : undefined"
          @click="minimised && (minimised = false)"
          @keydown.enter="restore"
          @keydown.space="restore"
        >
          <h2 class="text-ink-gray-9 truncate !text-base font-medium">
            {{ title }}
          </h2>
          <ComposeSaveState v-if="editor?.saveState" :state="editor.saveState" class="ml-1" />
          <span class="flex-1" />
          <Button
            v-if="!minimised"
            variant="ghost"
            :aria-label="__('Minimize')"
            :tooltip="__('Minimize')"
            @click.stop="minimised = true"
          >
            <template #icon><span class="lucide-minus size-4" aria-hidden="true" /></template>
          </Button>
          <Button
            v-if="!minimised"
            variant="ghost"
            :aria-label="expanded ? __('Shrink') : __('Expand')"
            :tooltip="expanded ? __('Shrink') : __('Expand')"
            @click="setExpanded(!expanded)"
          >
            <template #icon>
              <span
                :class="expanded ? 'lucide-arrow-down-right' : 'lucide-arrow-up-left'"
                class="size-4"
                aria-hidden="true"
              />
            </template>
          </Button>
          <Button
            variant="ghost"
            :aria-label="__('Close')"
            :tooltip="__('Close')"
            @click.stop="closeWindow"
          >
            <template #icon><span class="lucide-x size-4" aria-hidden="true" /></template>
          </Button>
        </header>
        <div v-show="!minimised" class="flex min-h-0 flex-1 flex-col">
          <LazyComposeMailEditor
            ref="composeMailEditor"
            :model-value="show"
            @update:model-value="show = !!$event"
            :mail-details
            :expanded
            :closes-with-page
            :reload-mails="() => emit('reloadMails')"
            @discard-mail="emit('discardMail')"
            @discard-started="emit('discardStarted')"
          />
        </div>
      </section>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { useStorage } from '@vueuse/core'
import { Button, usePortalTarget } from 'frappe-ui'
import { computed, onMounted, onUnmounted, ref, useTemplateRef, watch } from 'vue'

import type ComposeMailEditor from '@/apps/mail/components/ComposeMailEditor.vue'
import ComposeSaveState from '@/apps/mail/components/ComposeSaveState.vue'
import { LazyComposeMailEditor } from '@/apps/mail/components/lazyComposeEditor'
import { claimComposeWindow } from '@/apps/mail/composables/useComposeWindow'
import type { ComposeMailData } from '@/apps/mail/types'
import { provideAccountScope } from '@/apps/mail/utils/accountScope'
import { composeName } from '@/apps/mail/utils/composeName'

const show = defineModel<boolean>({ required: true })

const {
  mailDetails,
  startExpanded = false,
  startMinimised = false,
  account,
  closesWithPage = false,
} = defineProps<{
  mailDetails?: ComposeMailData
  startExpanded?: boolean
  startMinimised?: boolean
  account?: string
  closesWithPage?: boolean
}>()
if (account) provideAccountScope(() => account)

const emit = defineEmits(['reloadMails', 'discardMail', 'discardStarted'])

const editor = useTemplateRef<InstanceType<typeof ComposeMailEditor>>('composeMailEditor')
const overlayLayer = usePortalTarget()

claimComposeWindow(show, () => editor.value?.mail?.id || mailDetails?.id)

defineExpose({
  mail: computed(() => editor.value?.mail),
  passOn: () => editor.value?.passOn?.(),
})

const prefersExpanded = useStorage('mail-compose-expanded', false)
const expanded = ref(startExpanded || prefersExpanded.value)
const minimised = ref(startMinimised)
const setExpanded = (value: boolean) => {
  expanded.value = value
  prefersExpanded.value = value
}
watch(show, (open) => {
  if (!open) return
  expanded.value = startExpanded || prefersExpanded.value
  minimised.value = false
})

watch(
  () => editor.value?.saveState?.status,
  (status) => {
    if (status === 'gone') minimised.value = false
  },
)

const windowName = computed(() => composeName(mailDetails))

const title = computed<string>(() =>
  minimised.value ? editor.value?.mail?.subject?.trim() || windowName.value : windowName.value,
)

const restore = (e: KeyboardEvent) => {
  if (!minimised.value || e.target !== e.currentTarget) return
  e.preventDefault()
  minimised.value = false
}

const closeWindow = () => {
  if (editor.value?.isUntouched) void editor.value.discardMail()
  else show.value = false
}

const leaveExpanded = () => {
  if (editor.value?.isUntouched) void editor.value.discardMail()
  else minimised.value = true
}

const onEscape = (e: KeyboardEvent) => {
  if (e.key !== 'Escape' || e.defaultPrevented || !show.value) return
  if (!expanded.value || minimised.value) return
  if (document.querySelector('[data-reka-popper-content-wrapper]')) return
  if (document.querySelector('.dialog-content[data-state="open"]')) return
  setExpanded(false)
}

onMounted(() => window.addEventListener('keydown', onEscape))
onUnmounted(() => window.removeEventListener('keydown', onEscape))
</script>
