import { onScopeDispose, readonly, ref, watchEffect, type Ref } from 'vue'

const open = ref(false)

export const usePhoneEventFormOpen = () => readonly(open)

export const reportPhoneEventForm = (shown: Readonly<Ref<boolean>>) => {
  watchEffect(() => (open.value = shown.value))
  onScopeDispose(() => (open.value = false))
}
