<script setup lang="ts">
import { Button, Dropdown, type DropdownOptions } from 'frappe-ui'
import { computed, nextTick, ref } from 'vue'

import type { DocumentVersion } from '@/apps/drive'
import { versionDays, versionTime } from '@/platform/collab/versionDates'
import { translate as __ } from '@/platform/translation'

import { waitForFocusBack } from '../../focusBack'
import PersonAvatar from '../comments/PersonAvatar.vue'
import { versionAuthor } from './versionAuthor'
import VersionNameForm from './VersionNameForm.vue'

const props = defineProps<{
  versions: DocumentVersion[]
  canRestore: boolean
  isRestoring: boolean
  canSaveVersion: boolean
  isNamingCurrent?: boolean
  rename?: (version: DocumentVersion, label: string) => Promise<boolean>
}>()

const previewed = defineModel<DocumentVersion | null>('previewed', { required: true })
const emit = defineEmits<{
  restore: [version: DocumentVersion]
  download: [version: DocumentVersion]
  saveVersion: []
}>()

const days = computed(() => versionDays(props.versions))
const isCurrentViewed = computed(() => !previewed.value)
const showsSaveButton = computed(() => props.canSaveVersion && !props.isNamingCurrent)
const currentRowClass = computed(() => {
  const isClickable = !isCurrentViewed.value || showsSaveButton.value
  return isClickable ? 'hover:bg-surface-gray-1' : ''
})
const menuRow = ref<number | null>(null)
const renamingRow = ref<number | null>(null)
const newName = ref('')
const isSavingName = ref(false)
const renameForms = ref<{ focus(): void }[]>([])
const focusBack = waitForFocusBack()

function isViewed(version: DocumentVersion) {
  return previewed.value?.seq === version.seq
}

function versionRowClass(version: DocumentVersion) {
  return isViewed(version) ? 'bg-surface-gray-2' : 'hover:bg-surface-gray-1'
}

function rowButtonClass(version: DocumentVersion) {
  return isRenaming(version) ? 'pb-1.5 pt-3' : 'py-3'
}

function rowBorderClass(dayIndex: number, index: number) {
  const isLastOfDay = index === days.value[dayIndex].versions.length - 1
  const isLastDay = dayIndex === days.value.length - 1
  return !isLastOfDay || isLastDay ? 'border-b' : ''
}

function versionLabel(version: DocumentVersion) {
  return version.label || __('Autosave')
}

function labelClass(version: DocumentVersion) {
  return version.label ? 'text-ink-gray-7' : 'text-ink-gray-5'
}

function view(version: DocumentVersion | null) {
  previewed.value = version
}

function viewCurrent() {
  if (isCurrentViewed.value && props.canSaveVersion) {
    emit('saveVersion')
    return
  }

  view(null)
}

function actionsClass(version: DocumentVersion) {
  if (isViewed(version) || menuRow.value === version.seq) {
    return ''
  }

  return 'invisible group-hover:visible group-focus-within:visible'
}

function noteMenu(version: DocumentVersion, isOpen: boolean) {
  if (isOpen) {
    menuRow.value = version.seq
  } else if (menuRow.value === version.seq) {
    menuRow.value = null
  }
}

function isRenaming(version: DocumentVersion) {
  return renamingRow.value === version.seq
}

function showsLabel(version: DocumentVersion) {
  return !isRenaming(version)
}

function canRename(version: DocumentVersion) {
  return !!props.rename && (version.kind === 'auto' || version.kind === 'named')
}

async function focusNameBox() {
  await nextTick()
  renameForms.value[0]?.focus()
}

function startRenaming(version: DocumentVersion) {
  renamingRow.value = version.seq
  newName.value = version.label ?? ''
  focusBack.wait(() => void focusNameBox())
  void focusNameBox()
}

function stopRenaming() {
  renamingRow.value = null
  newName.value = ''
}

function passFocusToNameBox() {
  focusBack.focused()
}

async function saveName(version: DocumentVersion, isLeaving: boolean) {
  const label = newName.value.trim()
  if (!label || label === version.label || !props.rename) {
    stopRenaming()
    return
  }

  isSavingName.value = true
  let isRenamed = false
  try {
    isRenamed = await props.rename(version, label)
  } finally {
    isSavingName.value = false
  }

  if (isRenamed) {
    stopRenaming()
    return
  }

  if (!isLeaving) {
    await focusNameBox()
  }
}

function renameOption(version: DocumentVersion) {
  if (version.label) {
    return { label: __('Rename'), icon: 'lucide-pencil' }
  }

  return { label: __('Name this version'), icon: 'lucide-bookmark' }
}

function actions(version: DocumentVersion): DropdownOptions {
  const download = {
    label: 'Download',
    icon: 'lucide-download',
    onClick: () => emit('download', version),
  }
  if (!canRename(version)) {
    return [download]
  }

  return [{ ...renameOption(version), onClick: () => startRenaming(version) }, download]
}
</script>

<template>
  <ul>
    <li class="group relative border-y border-outline-gray-1" :class="currentRowClass">
      <div v-if="isNamingCurrent" class="flex items-center gap-2 px-4 py-2">
        <span class="flex size-5 shrink-0 items-center justify-center" aria-hidden="true">
          <span class="lucide-file size-4 text-ink-gray-6" />
        </span>
        <slot name="current" />
      </div>
      <button
        v-else
        type="button"
        class="flex w-full items-center gap-2 px-4 py-3 text-left"
        :aria-pressed="isCurrentViewed"
        @click="viewCurrent"
      >
        <span class="flex size-5 shrink-0 items-center justify-center" aria-hidden="true">
          <span class="lucide-file size-4 text-ink-gray-6" />
        </span>
        <span class="min-w-0 flex-1 truncate pr-8 text-sm-medium text-ink-gray-8">
          {{ __('Current version') }}
        </span>
      </button>
      <div
        v-if="showsSaveButton"
        class="absolute right-2 top-1/2 flex -translate-y-1/2 items-center"
      >
        <Button
          size="sm"
          variant="ghost"
          icon="lucide-bookmark"
          :tooltip="__('Save version')"
          :aria-label="__('Save version')"
          @click="emit('saveVersion')"
        />
      </div>
    </li>
    <li v-for="(day, dayIndex) in days" :key="day.label">
      <section>
        <h3
          v-if="day.label"
          class="sticky top-0 z-10 border-b border-outline-gray-1 bg-surface-elevation-1 px-4 py-2 text-xs text-ink-gray-5 md:bg-surface-base"
        >
          {{ day.label }}
        </h3>
        <ul>
          <li
            v-for="(version, index) in day.versions"
            :key="version.seq"
            class="group relative border-outline-gray-1"
            :class="[rowBorderClass(dayIndex, index), versionRowClass(version)]"
          >
            <button
              type="button"
              class="flex w-full gap-2 px-4 text-left"
              :class="rowButtonClass(version)"
              :aria-pressed="isViewed(version)"
              @click="view(version)"
            >
              <span
                v-if="version.agent"
                class="flex size-5 shrink-0 items-center justify-center rounded-full bg-surface-gray-7"
                aria-hidden="true"
              >
                <span class="lucide-sparkle size-3 text-ink-white" />
              </span>
              <PersonAvatar
                v-else
                :user="version.actor"
                :name="versionAuthor(version)"
                :image="version.person.user_image"
              />
              <span class="min-w-0 flex-1 space-y-0.5">
                <span class="flex items-baseline gap-1.5 pr-14">
                  <span class="min-w-0 truncate text-sm-medium text-ink-gray-8">
                    {{ versionAuthor(version) }}
                  </span>
                  <span class="shrink-0 text-xs text-ink-gray-5">{{ versionTime(version) }}</span>
                </span>
                <span
                  v-if="showsLabel(version)"
                  class="block truncate text-sm"
                  :class="labelClass(version)"
                >
                  {{ versionLabel(version) }}
                </span>
              </span>
            </button>
            <div
              class="absolute right-2 top-1.5 flex items-center [@media(hover:none)]:visible"
              :class="actionsClass(version)"
            >
              <Button
                v-if="canRestore"
                size="sm"
                variant="ghost"
                icon="lucide-undo-2"
                :tooltip="__('Restore this version')"
                :aria-label="__('Restore this version')"
                :disabled="isRestoring"
                @click="emit('restore', version)"
              />
              <Dropdown
                :options="actions(version)"
                align="end"
                @update:open="noteMenu(version, $event)"
              >
                <Button
                  size="sm"
                  variant="ghost"
                  icon="lucide-ellipsis"
                  :aria-label="__('More version actions')"
                  @focus="passFocusToNameBox"
                />
              </Dropdown>
            </div>
            <VersionNameForm
              v-if="isRenaming(version)"
              ref="renameForms"
              v-model="newName"
              class="pb-3 pl-11 pr-4"
              :label="__('New version name')"
              :is-saving="isSavingName"
              @save="saveName(version, $event)"
              @cancel="stopRenaming"
            />
          </li>
        </ul>
      </section>
    </li>
  </ul>
</template>
