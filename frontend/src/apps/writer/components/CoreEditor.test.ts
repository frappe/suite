import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick, ref, type App } from 'vue'

import CoreEditor from './CoreEditor.vue'

vi.mock('frappe-ui', async () => {
  const { defineComponent: define, h: render } = await import('vue')
  const passthrough = define({
    setup:
      (_, { slots }) =>
      () =>
        render('div', slots.default?.()),
  })
  return {
    Button: passthrough,
    Dropdown: passthrough,
    Popover: define({
      setup:
        (_, { slots }) =>
        () =>
          slots.trigger?.(),
    }),
    Tooltip: passthrough,
    toast: { info: () => {}, success: () => {}, warning: () => {}, error: () => {} },
  }
})
vi.mock('frappe-ui/editor', async (importOriginal) => {
  const { defineComponent: define, h: render, onBeforeUnmount, shallowRef } = await import('vue')
  const { Editor } = await import('@tiptap/vue-3')
  const { default: Document } = await import('@tiptap/extension-document')
  const { default: Paragraph } = await import('@tiptap/extension-paragraph')
  const { default: Text } = await import('@tiptap/extension-text')
  const empty = define({ setup: () => () => null })
  return {
    ...(await importOriginal<object>()),
    Editor: define({
      setup(_, { expose }) {
        const editor = shallowRef(new Editor({ extensions: [Document, Paragraph, Text] }))
        expose({ editor })
        onBeforeUnmount(() => editor.value.destroy())
        return () => render('div', { 'data-editor': '' })
      },
    }),
    EditorContent: empty,
    EditorDropZone: empty,
  }
})
vi.mock('./core-editor/WriterToolbar.vue', () => ({ default: { render: () => null } }))
vi.mock('./DocumentTabs.vue', () => ({ default: { render: () => h('nav', { 'data-tabs': '' }) } }))
vi.mock('./DocumentOutline.vue', () => ({ default: { render: () => null } }))
vi.mock('./ToCMobile.vue', () => ({
  default: { render: () => h('nav', { 'data-toc-mobile': '' }) },
}))
vi.mock('@/apps/drive', () => ({
  hasDefaultDocumentTitle: () => false,
  useDriveDialogs: () => ({ pickFile: async () => undefined }),
  useUsers: () => ({ users: ref([]) }),
  searchMentions: () => [],
}))

const mounted: App[] = []

afterEach(() => {
  for (const app of mounted.splice(0)) {
    app.unmount()
  }

  document.body.replaceChildren()
})

function coverSlots(showCover: boolean) {
  if (!showCover) {
    return {}
  }

  return { cover: () => h('div', 'Viewing a version') }
}

function mountWithCover() {
  const cover = ref(false)
  const host = defineComponent({
    setup: () => () =>
      h(
        CoreEditor,
        {
          file: { doc: { name: 'f1', file_name: 'Untitled' } },
          document: {},
          settings: {},
          editable: true,
        },
        coverSlots(cover.value),
      ),
  })
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp(host)
  app.config.globalProperties.__ = (text: string) => text
  app.mount(root)
  mounted.push(app)
  return { root, cover }
}

function shown(root: Element) {
  const scroller = root.querySelector<HTMLElement>('#editor-scroll-container')!
  return {
    isEditorShown: scroller.style.display !== 'none',
    hasTabs: root.querySelector('[data-tabs]') !== null,
    hasMobileToc: root.querySelector('[data-toc-mobile]') !== null,
  }
}

describe('CoreEditor cover', () => {
  it('hides the editor while a preview covers it, and shows it again after', async () => {
    const { root, cover } = mountWithCover()
    await nextTick()
    expect(shown(root)).toEqual({
      isEditorShown: true,
      hasTabs: true,
      hasMobileToc: true,
    })

    cover.value = true
    await nextTick()
    expect(root.textContent).toContain('Viewing a version')
    expect(shown(root)).toEqual({
      isEditorShown: false,
      hasTabs: false,
      hasMobileToc: false,
    })

    cover.value = false
    await nextTick()
    expect(shown(root)).toEqual({
      isEditorShown: true,
      hasTabs: true,
      hasMobileToc: true,
    })
  })
})
