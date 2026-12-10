import { onMounted, onUnmounted } from 'vue'

const targets = () => [document.documentElement, document.body]

export function useForcedDarkTheme() {
  let previous: { theme: string | null; mode: string | null }[] = []
  let themeObserver: MutationObserver | undefined
  let modeObserver: MutationObserver | undefined
  let userChangedTheme = false

  const forceDark = () => {
    for (const element of targets()) {
      if (element.getAttribute('data-theme') !== 'dark') element.setAttribute('data-theme', 'dark')
    }
  }

  const restore = (element: HTMLElement, name: string, value: string | null) => {
    if (value) element.setAttribute(name, value)
    else element.removeAttribute(name)
  }

  onMounted(() => {
    previous = targets().map((element) => ({
      theme: element.getAttribute('data-theme'),
      mode: element.getAttribute('data-theme-mode'),
    }))
    forceDark()
    for (const element of targets()) element.setAttribute('data-theme-mode', 'dark')
    themeObserver = new MutationObserver(forceDark)
    for (const element of targets()) {
      themeObserver.observe(element, { attributes: true, attributeFilter: ['data-theme'] })
    }
    modeObserver = new MutationObserver(() => {
      userChangedTheme = true
    })
    modeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme-mode'],
    })
  })

  onUnmounted(() => {
    themeObserver?.disconnect()
    modeObserver?.disconnect()
    if (userChangedTheme) {
      const mode = document.documentElement.getAttribute('data-theme-mode') || 'light'
      const resolved =
        mode === 'automatic'
          ? window.matchMedia('(prefers-color-scheme: dark)').matches
            ? 'dark'
            : 'light'
          : mode
      for (const element of targets()) {
        element.setAttribute('data-theme', resolved)
        element.setAttribute('data-theme-mode', mode)
      }
      return
    }
    targets().forEach((element, index) => {
      restore(element, 'data-theme', previous[index]?.theme ?? null)
      restore(element, 'data-theme-mode', previous[index]?.mode ?? null)
    })
  })
}
