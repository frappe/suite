import { onScopeDispose, readonly, ref, watchEffect, type Ref } from 'vue'

// Whether a phone's event form is up. It covers the whole screen, and the bottom bar steps aside
// for it. Not read from the URL: an existing event's form is `?edit=`, but a new one's `?new=` is
// taken off the URL as the form opens, so a reload or Back does not open it again.
const open = ref(false)

export const usePhoneEventFormOpen = () => readonly(open)

/** Call in the setup of the form's host, with whether it shows the phone's form. */
export const reportPhoneEventForm = (shown: Readonly<Ref<boolean>>) => {
  watchEffect(() => (open.value = shown.value))
  onScopeDispose(() => (open.value = false))
}
