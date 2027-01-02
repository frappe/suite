<template>
  <Section :label="__('Playback')">
    <PropertyRow :label="__('Replace')">
      <Button variant="ghost" class="max-w-[45%]" :tooltip="fileName" @click="openFilePicker">
        <span class="min-w-0 truncate text-ink-gray-7">{{ fileName }}</span>
      </Button>
    </PropertyRow>
    <PropertyRow
      :label="__('Autoplay')"
      class="cursor-pointer"
      @click="toggleFromRow($event, 'autoplay')"
    >
      <Switch :modelValue="activeElement.autoplay" @update:modelValue="setAutoplay" />
    </PropertyRow>
    <PropertyRow :label="__('Loop')" class="cursor-pointer" @click="toggleFromRow($event, 'loop')">
      <Switch :modelValue="activeElement.loop" @update:modelValue="setLoop" />
    </PropertyRow>
    <NumberControl
      :modelValue="activeElement.playbackRate ?? 1"
      :label="__('Speed')"
      suffix="x"
      :min="0.5"
      :max="2"
      :max-digits="3"
      :step="0.1"
      @update:modelValue="playbackRate.set"
      @change-start="playbackRate.begin"
      @change-end="playbackRate.commit"
    />
    <input ref="filePicker" type="file" class="hidden" accept="video/*" @change="replaceVideo" />
  </Section>
</template>

<script setup lang="ts">
import { Button, Switch } from 'frappe-ui'
import { computed, useTemplateRef } from 'vue'

import NumberControl from '@/apps/slides/components/controls/NumberControl.vue'
import PropertyRow from '@/apps/slides/components/controls/PropertyRow.vue'
import Section from '@/apps/slides/components/controls/Section.vue'
import { setElementProperty, useElementProperty } from '@/apps/slides/composables/editProperty'
import { activeElement } from '@/apps/slides/stores/element'
import { handleUploadedMedia, mediaFileName } from '@/apps/slides/utils/mediaUploads'

const setAutoplay = (value: boolean) => setElementProperty('autoplay', value)
const setLoop = (value: boolean) => setElementProperty('loop', value)

const toggleFromRow = (e: MouseEvent, property: 'autoplay' | 'loop') => {
  if (e.target instanceof Element && !e.target.closest('button'))
    setElementProperty(property, !activeElement.value[property])
}

const playbackRate = useElementProperty('playbackRate')

const fileName = computed(() => mediaFileName(activeElement.value?.src))

const filePicker = useTemplateRef<HTMLInputElement>('filePicker')

const openFilePicker = () => filePicker.value?.click()

const replaceVideo = (e: Event) => {
  if (!(e.target instanceof HTMLInputElement)) return
  const file = e.target.files?.[0]
  if (file) handleUploadedMedia([file], activeElement.value)
  e.target.value = ''
}
</script>
