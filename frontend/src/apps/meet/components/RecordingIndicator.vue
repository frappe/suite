<script setup lang="ts">
import { Button } from 'frappe-ui'
import { computed, onMounted, onUnmounted, ref } from 'vue'

import { translate as __ } from '@/platform/translation'

import {
  captureActivityLabel,
  captureLabel,
  captureNotice,
  type RecordingState,
} from '../utils/capturePresentation'

const props = withDefaults(defineProps<{ recording: RecordingState; canStop?: boolean }>(), {
  canStop: false,
})
const emit = defineEmits<{ click: [] }>()
const now = ref(Date.now())
let timer: ReturnType<typeof setInterval> | undefined

const elapsed = computed(() => {
  const seconds = Math.max(
    0,
    Math.floor((now.value - new Date(props.recording.started_at).getTime()) / 1000),
  )
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const remainder = seconds % 60
  return [hours, minutes, remainder]
    .flatMap((part, index) => (hours > 0 || index > 0 ? [String(part).padStart(2, '0')] : []))
    .join(':')
})

const interruptionLabel = computed(() =>
  __('{0} interrupted', [captureActivityLabel(props.recording) || __('Capture')]),
)

onMounted(() => (timer = setInterval(() => (now.value = Date.now()), 1000)))
onUnmounted(() => timer && clearInterval(timer))
</script>

<template>
  <Button
    :theme="recording.status === 'Interrupted' ? 'amber' : 'red'"
    variant="subtle"
    size="sm"
    :icon-left="recording.status === 'Interrupted' ? 'lucide-triangle-alert' : 'lucide-circle-stop'"
    :label="
      recording.status === 'Interrupted'
        ? interruptionLabel
        : `${captureActivityLabel(recording)} ${elapsed}`
    "
    :aria-label="
      recording.status === 'Interrupted'
        ? interruptionLabel
        : `${captureNotice(recording)} ${elapsed}`
    "
    :disabled="!canStop || recording.status === 'Stopping'"
    role="status"
    aria-live="polite"
    :tooltip="
      canStop ? __('Stop {0}', [captureLabel(recording).toLowerCase()]) : captureNotice(recording)
    "
    @click="emit('click')"
  />
</template>
