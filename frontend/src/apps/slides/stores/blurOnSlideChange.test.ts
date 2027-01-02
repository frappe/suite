import { fromAny } from '@total-typescript/shoehorn'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, type Ref } from 'vue'

vi.mock('@/apps/slides/utils/mediaUploads', () => ({ getAttachmentUrl: () => '' }))
vi.mock('@/apps/slides/router', () => ({ router: { replace: () => Promise.resolve() } }))

const editorState = vi.hoisted(() => ({ text: '', html: '<p></p>' }))

vi.mock('@/apps/slides/composables/useTextEditor', async () => {
  const { ref } = await import('vue')
  const editor = {
    setEditable: () => {},
    isFocused: false,
    commands: { blur: () => {}, focus: () => {}, setTextSelection: () => {} },
    getText: () => editorState.text,
    getHTML: () => editorState.html,
    destroy: () => {},
  }
  const activeEditor = ref<typeof editor | null>(null)
  return {
    useTextEditor: () => ({
      initTextEditor: () => {
        activeEditor.value = editor
      },
      activeEditor,
    }),
  }
})

const { activeElementIds, focusElementId } = await import('./element')
const { slides: storeSlides, slideIndex, changeEditorSlide } = await import('./slide')
const slides = fromAny<
  Ref<(Record<string, unknown> & { elements: Record<string, unknown>[] })[]>,
  unknown
>(storeSlides)
const { slidesLength } = await import('./presentation')
const { setCommandHistory } = await import('./historyMeta')

const text = (id: string) => ({ id, type: 'text', left: 10, top: 10, width: 100, height: 100 })

interface RecordedCommand {
  execute: (slides: unknown[]) => void
  jumpToSlideId?: string
}

describe('leaving a slide while a text element is focused', () => {
  let recorded: RecordedCommand[]

  beforeEach(async () => {
    recorded = []
    setCommandHistory({
      execute: (command: RecordedCommand) => {
        command.execute(slides.value)
        recorded.push(command)
      },
    })

    slides.value = [
      { clientId: 'A', elements: [text('t1')] },
      { clientId: 'B', elements: [text('t2')] },
    ]
    slidesLength.value = 2
    slideIndex.value = 0
    activeElementIds.value = []
    focusElementId.value = null
    editorState.text = ''
    editorState.html = '<p></p>'

    for (let i = 0; i < 4; i++) await nextTick()
  })

  it('deletes the emptied text box off the slide it was on', async () => {
    activeElementIds.value = ['t1']
    focusElementId.value = 't1'
    for (let i = 0; i < 4; i++) await nextTick()

    changeEditorSlide(1)
    for (let i = 0; i < 6; i++) await nextTick()

    expect(slideIndex.value).toBe(1)
    expect(slides.value[0].elements).toEqual([])
    expect(slides.value[1].elements.map((e) => e.id)).toEqual(['t2'])
    expect(recorded.map((c) => c.jumpToSlideId)).toEqual(['A'])
  })

  it('deletes a text box left holding nothing but whitespace', async () => {
    editorState.text = '    '
    editorState.html = '<p><span style="font-size: 16px">    </span></p>'

    activeElementIds.value = ['t1']
    focusElementId.value = 't1'
    for (let i = 0; i < 4; i++) await nextTick()

    changeEditorSlide(1)
    for (let i = 0; i < 6; i++) await nextTick()

    expect(slides.value[0].elements).toEqual([])
  })

  it('keeps a text box holding blank lines', async () => {
    editorState.text = '​\n\n​\n\n​'
    editorState.html = '<p><span style="font-size: 16px">​</span></p>'.repeat(3)

    activeElementIds.value = ['t1']
    focusElementId.value = 't1'
    for (let i = 0; i < 4; i++) await nextTick()

    changeEditorSlide(1)
    for (let i = 0; i < 6; i++) await nextTick()

    expect(slides.value[0].elements.map((e) => e.id)).toEqual(['t1'])
  })

  it('does not pair magic-move refIds against the slide it navigated to', async () => {
    const legacyHTML = '<p><span style="font-size: 16px">hello</span></p><p></p>'
    slides.value[0].elements[0].content = legacyHTML
    slides.value[1].transition = 'Magic Move'
    editorState.text = 'hello'
    editorState.html = legacyHTML

    activeElementIds.value = ['t1']
    focusElementId.value = 't1'
    for (let i = 0; i < 4; i++) await nextTick()

    changeEditorSlide(1)
    for (let i = 0; i < 6; i++) await nextTick()

    expect(recorded).toEqual([])
    expect(slides.value[0].elements[0].refId).toBeUndefined()
  })
})
