<template>
  <BubbleMenu
    :editor
    :plugin-key="LINK_POPOVER"
    :should-show
    :get-referenced-virtual-element
    :options="{ placement: 'bottom-start', offset: 6 }"
    class="z-20"
    data-slot="link-popover"
    @focusout="onFocusOut"
    @keydown.esc.stop.prevent="close"
  >
    <div
      class="flex min-w-60 max-w-80 items-center gap-0.5 rounded-5 border border-outline-gray-2 bg-surface-elevation-2 p-1 shadow-lg"
      role="dialog"
      :aria-label="__('Link')"
    >
      <form
        v-if="editing"
        class="grid flex-1 grid-cols-[auto_1fr_auto] items-center gap-1"
        @submit.prevent="apply"
      >
        <template v-if="textEditable">
          <span class="lucide-type ms-1 size-3.5 text-ink-gray-5" aria-hidden="true" />
          <TextInput
            v-model="draftText"
            size="sm"
            :placeholder="__('Text to show')"
            :aria-label="__('Link text')"
          />
        </template>
        <span class="lucide-link col-start-1 ms-1 size-3.5 text-ink-gray-5" aria-hidden="true" />
        <TextInput
          ref="input"
          v-model="draft"
          size="sm"
          :placeholder="__('Paste or type a link')"
          :aria-label="__('Link address')"
          :aria-invalid="invalid"
          @update:model-value="invalid = false"
        />
        <ToolbarButton compact icon="lucide-check" :label="__('Apply')" type="submit" />
      </form>
      <template v-else>
        <span class="lucide-globe ms-1 size-3.5 shrink-0 text-ink-gray-5" aria-hidden="true" />
        <span class="min-w-0 flex-1 truncate px-1 text-sm text-ink-gray-8" :title="href">
          {{ href }}
        </span>
        <ToolbarButton compact icon="lucide-external-link" :label="__('Open')" @click="openLink" />
        <ToolbarButton
          compact
          icon="lucide-pencil"
          :label="__('Edit')"
          shortcut="Mod-k"
          @click="editor.commands.openLinkEditor()"
        />
        <ToolbarButton
          compact
          icon="lucide-link-2-off"
          :label="__('Remove link')"
          @click="removeLink(editor)"
        />
      </template>
    </div>
  </BubbleMenu>
</template>

<script setup lang="ts">
import { posToDOMRect, type Editor } from '@tiptap/core'
import { BubbleMenu } from '@tiptap/vue-3/menus'
import { TextInput } from 'frappe-ui'
import { nextTick, ref, toRef, useTemplateRef, watch } from 'vue'

import {
  applyLink,
  editableLinkText,
  isEditingLink,
  LINK_POPOVER,
  linkRange,
  normalizeHref,
  removeLink,
} from '@/apps/writer/extensions/link-editing'
import { translate as __ } from '@/platform/translation'

import ToolbarButton from './ToolbarButton.vue'
import { useLiveEditorState } from './useEditorVersion'

type ShouldShow = InstanceType<typeof BubbleMenu>['$props']['shouldShow']

const props = defineProps<{ editor: Editor }>()

const { live } = useLiveEditorState(toRef(props, 'editor'))
const editing = live(() => isEditingLink(props.editor.state))
const href = live((): string => props.editor.getAttributes('link').href ?? '')

const shouldShow: ShouldShow = ({ editor, state, view }) =>
  editor.isEditable &&
  (isEditingLink(state) || (state.selection.empty && view.hasFocus() && editor.isActive('link')))

function getReferencedVirtualElement() {
  const { view, state } = props.editor
  const range = linkRange(state) ?? state.selection
  const rect = posToDOMRect(view, range.from, range.to)
  return { getBoundingClientRect: () => rect, getClientRects: () => [rect] }
}

const draft = ref('')
const draftText = ref('')
const textEditable = ref(false)
const invalid = ref(false)
const input = useTemplateRef<InstanceType<typeof TextInput>>('input')

watch(editing, async (isEditing) => {
  if (!isEditing) return
  draft.value = href.value
  const text = editableLinkText(props.editor.state)
  textEditable.value = text !== null
  draftText.value = text ?? ''
  invalid.value = false
  await nextTick()
  const element = input.value?.inputElement
  element?.focus({ preventScroll: true })
  element?.select()
})

function apply() {
  const next = normalizeHref(draft.value)
  if (!draft.value.trim() && href.value) removeLink(props.editor)
  else if (next) applyLink(props.editor, next, textEditable.value ? draftText.value : '')
  else invalid.value = true
}

function close() {
  if (props.editor.commands.closeLinkEditor()) props.editor.commands.focus()
}

function openLink() {
  window.open(href.value, '_blank', 'noopener,noreferrer')
}

function onFocusOut(event: FocusEvent) {
  const checkedEventTarget = event.currentTarget
  if (!(checkedEventTarget instanceof HTMLElement)) return

  const popover = checkedEventTarget
  setTimeout(() => {
    const focused = document.activeElement
    if (focused && (popover.contains(focused) || props.editor.view.dom.contains(focused))) return
    props.editor.commands.closeLinkEditor()
  })
}
</script>
