import { withBlankLines } from './text-editor'

export const createEditorBody = () => {
  let last = { value: '', body: '' }
  return {
    toEditor: (body: string) => (body === last.body ? last.value : body),
    fromEditor: (value: string) => {
      last = { value, body: withBlankLines(value) }
      return last.body
    },
  }
}
