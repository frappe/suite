import { onScopeDispose, ref, watch, type Ref } from 'vue'

const holder = ref<symbol | null>(null)
let dismiss: (() => void) | null = null
let heldDraft: (() => string | undefined) | null = null

const release = (id: symbol) => {
  if (holder.value !== id) return
  holder.value = null
  dismiss = null
  heldDraft = null
}

export const claimComposeWindow = (
  show: Ref<boolean | undefined>,
  draftId?: () => string | undefined,
) => {
  const id = Symbol('compose-window')

  watch(
    show,
    (open) => {
      if (open) {
        holder.value = id
        dismiss = () => (show.value = false)
        heldDraft = draftId ?? null
      } else release(id)
    },
    { immediate: true },
  )

  watch(holder, (current) => {
    if (show.value && current !== id) show.value = false
  })

  onScopeDispose(() => release(id))
}

export const composeWindowDraft = () => heldDraft?.()

export const closeComposeWindow = () => {
  if (!holder.value) return false
  dismiss?.()
  return true
}

export const closeComposeWindowFor = (mailIds: string[]) => {
  const held = composeWindowDraft()
  if (held && mailIds.includes(held)) closeComposeWindow()
}

export const isComposeWindowOpen = () => !!holder.value
