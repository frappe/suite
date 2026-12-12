import type { InjectionKey, Ref } from 'vue'

export interface FormSubpage {
  target: Readonly<Ref<HTMLElement | null>>
  shown: Readonly<Ref<string | null>>
  open: (title: string) => void
  close: () => void
}

export const FORM_SUBPAGE: InjectionKey<FormSubpage> = Symbol('form-subpage')
