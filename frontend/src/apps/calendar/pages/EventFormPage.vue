<template>
  <DatesFirstForm
    v-if="form"
    ref="formView"
    touch
    :start="form.start"
    :event="form.event"
    :loading
    :ask-before-leaving="form.askBeforeLeaving"
    :created-action="form.createdAction"
    @saved="saved"
    @created="(event: CreatedEvent) => (made = event)"
    @close="goBack"
  />
</template>

<script setup lang="ts">
import { onUnmounted, ref, useTemplateRef } from 'vue'
import { onBeforeRouteLeave, useRouter } from 'vue-router'

import DatesFirstForm from '@/apps/calendar/components/DatesFirst/DatesFirstForm.vue'
import { takePendingEventForm } from '@/apps/calendar/composables/eventFormHandoff'
import { userStore } from '@/apps/calendar/stores/user'
import type { CreatedEvent } from '@/apps/calendar/utils/newEventDraft'
import { slideRouteChange } from '@/platform/page-slide'

const router = useRouter()
const store = userStore()
const formView = useTemplateRef('formView')

const form = takePendingEventForm()
const loading = ref(true)
if (form) void store.loadForEventForm().then(() => (loading.value = false))
else void router.replace('/calendar')

let made: CreatedEvent | undefined
let done = false
let leavingByRoute = false

const goBack = () => {
  if (done) return
  done = true
  if (router.options.history.state.back) router.back()
  else void router.replace('/calendar')
}

const saved = () => {
  if (leavingByRoute) done = true
  else goBack()
}

onBeforeRouteLeave(async () => {
  if (!form) return true
  if (!done && formView.value) {
    leavingByRoute = true
    try {
      if (await formView.value.canLeave()) done = true
    } finally {
      leavingByRoute = false
    }
    if (!done) return false
  }
  return slideRouteChange(router, 'down')
})

onUnmounted(() => form?.onDone?.(made))
</script>
