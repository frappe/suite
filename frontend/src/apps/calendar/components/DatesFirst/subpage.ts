import type { InjectionKey, Ref } from 'vue'

/**
 * A screen of its own within the phone's form page, such as the guests: it takes the page's place,
 * under a header that goes back to the form, and Back closes it.
 */
export interface FormSubpage {
  /** Where the open screen's content goes. */
  target: Readonly<Ref<HTMLElement | null>>
  /** The title of the screen that is open, if one is. */
  shown: Readonly<Ref<string | null>>
  open: (title: string) => void
  close: () => void
}

export const FORM_SUBPAGE: InjectionKey<FormSubpage> = Symbol('form-subpage')
