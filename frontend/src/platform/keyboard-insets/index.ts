import { onMounted, onUnmounted, readonly, ref } from 'vue'

export const useKeyboardInsets = () => {
  const top = ref(0)
  const height = ref(window.innerHeight)
  const bottom = ref(0)

  const update = () => {
    const viewport = window.visualViewport
    if (!viewport) return

    height.value = viewport.height
    top.value = viewport.offsetTop
    bottom.value = Math.max(0, window.innerHeight - viewport.offsetTop - viewport.height)
  }

  onMounted(() => {
    update()
    window.visualViewport?.addEventListener('resize', update)
    window.visualViewport?.addEventListener('scroll', update)
    window.addEventListener('resize', update)
  })

  onUnmounted(() => {
    window.visualViewport?.removeEventListener('resize', update)
    window.visualViewport?.removeEventListener('scroll', update)
    window.removeEventListener('resize', update)
  })

  return { top, height, bottom }
}

let holds = 0

export const useStillDocument = () => {
  onMounted(() => {
    if (holds++) return
    Object.assign(document.body.style, { overflow: 'hidden', position: 'fixed', width: '100%' })
    document.documentElement.style.overflow = 'hidden'
  })
  onUnmounted(() => {
    if (--holds) return
    Object.assign(document.body.style, { overflow: '', position: '', width: '' })
    document.documentElement.style.overflow = ''
  })
}

const NON_TEXT_INPUT_TYPES = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'hidden',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
])
const isEditable = (el: Element | null) => {
  if (!el) return false
  if (el instanceof HTMLInputElement) return !NON_TEXT_INPUT_TYPES.has(el.type)
  return el.tagName === 'TEXTAREA' || (el instanceof HTMLElement && el.isContentEditable)
}

const KEYBOARD_MIN_HEIGHT = 150
export const watchOnScreenKeyboard = () => {
  const up = ref(false)
  const visibleHeight = () => window.visualViewport?.height ?? window.innerHeight
  let width = window.innerWidth
  let fullHeight = Math.max(window.innerHeight, visibleHeight())

  const screenTaken = () => {
    const height = visibleHeight()
    if (window.innerWidth !== width) {
      width = window.innerWidth
      fullHeight = Math.max(window.innerHeight, height)
    }
    fullHeight = Math.max(fullHeight, height)
    return fullHeight - height >= KEYBOARD_MIN_HEIGHT
  }
  const sync = () => {
    up.value = isEditable(document.activeElement) && screenTaken()
  }
  const syncSoon = () => requestAnimationFrame(sync)

  document.addEventListener('focusin', syncSoon)
  document.addEventListener('focusout', syncSoon)
  window.visualViewport?.addEventListener('resize', sync)
  window.addEventListener('resize', sync)
  const stop = () => {
    document.removeEventListener('focusin', syncSoon)
    document.removeEventListener('focusout', syncSoon)
    window.visualViewport?.removeEventListener('resize', sync)
    window.removeEventListener('resize', sync)
  }
  return { up: readonly(up), sync, stop }
}

let shared: ReturnType<typeof watchOnScreenKeyboard> | undefined

export const useOnScreenKeyboard = () => (shared ??= watchOnScreenKeyboard())
