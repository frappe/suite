import { Extension } from '@tiptap/core'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    cleanStyles: {
      cleanStyles: () => ReturnType
    }
  }
}

type StyleValidator = (value: string) => boolean
type StyleNormalizer = (value: string) => string | null

interface CleanStylesOptions {
  validators?: Record<string, StyleValidator>

  normalizers?: Record<string, StyleNormalizer>

  allowProperty?: (property: string, value: string) => boolean
}

const CleanStyles = Extension.create<CleanStylesOptions>({
  name: 'cleanStyles',

  addOptions() {
    return {
      validators: {},
      normalizers: {},
      allowProperty: () => true,
    }
  },

  addCommands() {
    return {
      cleanStyles:
        () =>
        ({ state, tr, dispatch }) => {
          const { doc, schema } = state
          const textStyleType = schema.marks.textStyle
          doc.descendants((node, pos) => {
            const styleMark = node.marks.filter(
              (mark) => mark.type.name === textStyleType.name,
            )?.[0]

            let attrs = node.attrs

            for (const [key, validator] of Object.entries(this.options.validators ?? {})) {
              const value = attrs[key]
              if (value && !validator(`${value}`)) {
                const validAttrs = { ...attrs }
                delete validAttrs[key]
                attrs = validAttrs
                tr.setNodeMarkup(pos, undefined, attrs)
              }
              if (styleMark) {
                const value = styleMark.attrs[key]
                if (value && !validator(`${value}`)) {
                  const nextAttrs = { ...attrs }
                  delete nextAttrs[key]
                  const from = pos
                  const to = pos + node.nodeSize
                  tr.removeMark(from, to, textStyleType)
                  if (Object.keys(attrs).length) {
                    tr.addMark(from, to, textStyleType.create(attrs))
                  }
                }
              }
            }
          })

          if (tr.steps.length) {
            dispatch?.(tr)
          }

          return true
        },
    }
  },
})

export default CleanStyles
