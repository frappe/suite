import type { InjectionKey } from 'vue'

export type RenameDocument = (title: string) => Promise<void>

export const RENAME_DOCUMENT: InjectionKey<RenameDocument> = Symbol('writer rename document')
