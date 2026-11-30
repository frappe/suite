import type { Editor } from '@tiptap/core'
import { SuggestionExtension } from 'frappe-ui/editor'
import type { Component } from 'vue'

import type { MentionUser } from '@/apps/drive'

export const mentionMenuExtension = (listComponent: Component) =>
  SuggestionExtension.configure<MentionUser>({
    name: 'mentionMenu',
    trigger: '@',
    items: () => [],
    listComponent,
    allowedPrefixes: [' ', ' ', '(', '[', '"', "'", '“', '‘'],
    floatingOptions: { placement: 'bottom-start', offset: [0, 8] },
    command: ({ editor, item, range }) => {
      const mention = { type: 'mention', attrs: { id: item.value, label: item.label } }
      editor
        .chain()
        .focus()
        .insertContentAt(range, [mention, { type: 'text', text: ' ' }])
        .run()
    },
  }).extend({
    addOptions() {
      const options = this.parent?.()
      if (!options) throw new Error('The suggestion extension has no options')
      return {
        ...options,
        suggestion: {
          ...options.suggestion,
          allow: ({ editor }: { editor: Editor }) =>
            !editor.isActive('code') && !editor.isActive('codeBlock'),
        },
      }
    },
  })
